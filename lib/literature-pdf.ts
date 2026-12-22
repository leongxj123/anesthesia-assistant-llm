import { lookup } from 'node:dns';
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { get } from 'node:https';
import { BlockList, isIPv4 } from 'node:net';
import { join } from 'node:path';
import { SearchRequestError, withSearchTimeout } from './search-request';

type Paper = {
  pageCount: number;
  pages: { page: number; text: string }[];
  truncated: boolean;
  title?: string;
  doi?: string;
};

type RenderedPage = { page: number; imageDataUrl: string };

const invalid = () => new SearchRequestError(400, '仅支持公开的文献 PDF 或期刊文章链接');
const unavailable = () => new SearchRequestError(422, '未能取得可核对的 PDF 原文');
const maxFile = 12 * 1024 * 1024;
const maxIndex = 512 * 1024;
const blocked = new BlockList();
// 仅连接已检查的 A 记录。拒绝特殊用途网段、云平台管理地址和所有 IP 字面量。
for (const range of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '168.63.129.16/32',
  '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.31.196.0/24',
  '192.52.193.0/24', '192.88.99.0/24', '192.168.0.0/16', '192.175.48.0/24',
  '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4',
]) {
  const [network, prefix] = range.split('/');
  blocked.addSubnet(network, Number(prefix));
}

function isArticle(url: URL) {
  return /^\/(?:[a-z]{2}\/)?article\/doi\/10\.\d{4,9}\/[^/]+\/?$/i.test(url.pathname) ||
    (/^(?:www\.)?hnysfww\.com$/.test(url.hostname) &&
      /^\/(?:mobile\/)?article\.php$/.test(url.pathname) && /^\?id=\d+(?:&_d_id=[a-f\d]+)?$/i.test(url.search));
}

function checkedUrl(value: string, base?: URL): URL {
  if (!value || value.length > 4096) throw invalid();
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    throw invalid();
  }
  // 旧索引中的 http 地址只尝试其 HTTPS 版本，绝不明文下载或降级。
  if (!base && url.protocol === 'http:' && !url.port) url.protocol = 'https:';
  if (url.protocol !== 'https:' || url.port || url.username || url.password ||
      !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i.test(url.hostname) ||
      /\.(local|internal|lan|localhost|home|test|invalid|example)$/i.test(url.hostname) ||
      [...url.searchParams.keys()].some((key) => /token|secret|key|auth|sig(nature)?$|credential|password/i.test(key)) ||
      (!/\.pdf$/i.test(url.pathname) && !isArticle(url))) throw invalid();
  url.hash = '';
  return url;
}

function request(url: URL, signal: AbortSignal) {
  return new Promise<IncomingMessage>((resolve, reject) => {
    // 禁用连接池，逐跳复查；校验与连接共用同一组 DNS 结果，TLS 校验仍使用原域名。
    get(url, {
      agent: false, signal, family: 4, rejectUnauthorized: true,
      headers: { Accept: isArticle(url) ? 'text/html' : 'application/pdf', 'Accept-Encoding': 'identity' },
      lookup(host, _options, done) {
        lookup(host, { family: 4, all: true }, (err, results) => {
          if (err || !results?.length || results.some(({ address }) => !isIPv4(address) || blocked.check(address))) {
            done(unavailable(), '');
          } else {
            done(null, results[0].address, 4);
          }
        });
      },
    }, resolve).on('error', reject);
  });
}

async function readFile(response: IncomingMessage, limit: number) {
  const tooLarge = () => new SearchRequestError(413, '原文文件过大，已跳过解析');
  if (Number(response.headers['content-length']) > limit) throw tooLarge();
  let bytes = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of response) {
    bytes += chunk.length;
    if (bytes > limit) throw tooLarge();
    chunks.push(chunk);
  }
  if (!response.complete) throw unavailable();
  return Buffer.concat(chunks, bytes);
}

/** 只接受出版商指明的同源 PDF，或已知索引中唯一的文献下载项，禁止猜测正文链接。 */
function articlePdf(index: URL, html: string) {
  const metadata = html.match(/<meta\b[^>]{1,8192}>/gi) || [];
  const links = metadata.filter((tag) => /\bname\s*=\s*["']citation_pdf_url["']/i.test(tag))
    .map((tag) => tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i)?.[1]);
  if (/^(?:www\.)?hnysfww\.com$/.test(index.hostname)) {
    for (const match of html.matchAll(/<a\s[^>]{0,500}\bhref\s*=\s*["'](\/data\/article\/\d+\.pdf)["']/gi)) {
      links.push(match[1]);
    }
  }
  if (new Set(links).size !== 1 || !links[0]) throw unavailable();
  const pdf = checkedUrl(links[0].replace(/&amp;/gi, '&'), index);
  if (pdf.origin !== index.origin || !/\.pdf$/i.test(pdf.pathname) || isArticle(pdf)) throw unavailable();
  return pdf;
}

async function download(url: URL, signal: AbortSignal) {
  for (let hop = 0; hop < 4; hop++) {
    signal.throwIfAborted();
    const response = await request(url, signal);
    try {
      const { statusCode, headers } = response;
      if ([301, 302, 303, 307, 308].includes(statusCode || 0) && headers.location) {
        let next: URL;
        try {
          next = checkedUrl(headers.location, url);
        } catch {
          throw unavailable();
        }
        if (next.origin !== url.origin || isArticle(next) !== isArticle(url)) throw unavailable();
        url = next;
        continue;
      }
      if (statusCode !== 200 || (headers['content-encoding'] && headers['content-encoding'] !== 'identity')) {
        throw unavailable();
      }
      if (isArticle(url)) {
        if (!/^text\/html\b/i.test(headers['content-type'] || '')) throw unavailable();
        url = articlePdf(url, (await readFile(response, maxIndex)).toString('utf8'));
        continue;
      }
      const file = await readFile(response, maxFile);
      if (!file.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw unavailable();
      // 湖南药事服务网会在下载重定向中添加临时追踪参数，不能把它当作新的文献。
      if (/^(?:www\.)?hnysfww\.com$/.test(url.hostname)) url.searchParams.delete('_d_id');
      return { file, url: url.href };
    } finally {
      response.destroy();
    }
  }
  throw unavailable();
}

/** 原生字体或图片库崩溃也只影响一次请求。子进程不继承应用密钥、调试参数或标准输出。 */
async function extract(file: Buffer, signal: AbortSignal, page?: number) {
  signal.throwIfAborted();
  const { fork } = process.getBuiltinModule('node:child_process');
  const options = {
    windowsHide: true, env: { NODE_ENV: process.env.NODE_ENV },
    execArgv: ['--max-old-space-size=192', '--max-semi-space-size=16'],
    serialization: 'advanced' as const, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] as ('ignore' | 'ipc')[],
  };
  const child = fork(join(process.cwd(), 'lib', 'literature-pdf-worker.mjs'), [], options);
  const cancel = () => { if (child.exitCode === null && !child.killed) child.kill('SIGKILL'); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    return await new Promise<Paper | RenderedPage>((resolve, reject) => {
      child.once('message', (result: Paper | Buffer | null) => {
        if (page && Buffer.isBuffer(result) && result.length > 0 && result.length <= 2 * 1024 * 1024) {
          resolve({ page, imageDataUrl: 'data:image/jpeg;base64,' + result.toString('base64') });
        } else if (!page && result && !Buffer.isBuffer(result) && Array.isArray(result.pages) &&
            result.pages.length <= 80 && Number.isSafeInteger(result.pageCount) && result.pageCount > 0) {
          resolve(result);
        } else {
          reject(unavailable());
        }
      });
      child.once('error', () => reject(unavailable()));
      child.once('exit', () => reject(unavailable()));
      child.send({ file, page }, (err) => { if (err) reject(unavailable()); });
    });
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
  }
}

let active = 0;
export async function readLiteraturePdf(input: string, signal: AbortSignal, page?: number) {
  const url = checkedUrl(input);
  if (page !== undefined && (!Number.isSafeInteger(page) || page < 1 || page > 80)) {
    throw new SearchRequestError(400, '页码须为 1 至 80 的整数');
  }
  if (active >= 3) throw new SearchRequestError(429, '原文读取繁忙，请稍后重试');
  active++;
  try {
    return await withSearchTimeout(signal, 18_000, async (bounded) => {
      const result = await download(url, bounded);
      const fingerprint = createHash('sha256').update(result.file).digest('hex');
      return { url: result.url, fingerprint, ...await extract(result.file, bounded, page) };
    });
  } finally {
    active--;
  }
}
