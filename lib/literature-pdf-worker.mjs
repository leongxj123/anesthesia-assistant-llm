import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const maxPages = 80;
const maxText = 240_000;
const root = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));

function pageText(items) {
  // 只规整版面空白和全角 ASCII，保留页界、换行、单位、大小关系与上下标。
  return items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
    .join('').replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[^\S\n]+/g, ' ').replace(/([\u3400-\u9fff]) (?=[\u3400-\u9fff])/g, '$1')
    .replace(/ *\n+ */g, '\n').trim();
}

function firstPageMetadata(first, pdfTitle) {
  const header = first.slice(0, 2400);
  // 仅检查首页明确标出的 DOI；存在多个候选时不自动绑定。
  const ids = [...header.split(/(?:参考文献|^references\s*$)/im)[0].replace(/[⁃‐‑]/g, '-').matchAll(
    /(?:^|\s)doi\s*:\s*(10\.\d{4,9}\s*\/\s*[a-z0-9._;()/:-]+(?:-\s+\d+)?)(?=\s|$)/gi
  )].map((match) => match[1].replace(/\s+/g, '').replace(/[.;:]+$/, '').toLowerCase())
    .filter((id) => !/[/-]$/.test(id));
  const doi = new Set(ids).size === 1 ? ids[0] : undefined;
  const labeled = header.match(/(?:^|\n)题目\s*:\s*([\s\S]{6,240}?)\n作者\s*:/)?.[1];
  const normalized = (s) => s.toLowerCase().replace(/\s/g, '');
  const lines = header.split('\n').slice(0, 7);
  const suffix = /(?:专家共识|专家意见|实践指南|临床指南|管理指南|诊疗指南)(?:\((?:19|20)\d{2}\))?$/;
  const row = lines.findIndex((line) => suffix.test(line) && /^[\u3400-\u9fff()0-9]{4,70}$/.test(line));
  let printed = lines[row];
  if (row > 0 && /^[\u3400-\u9fff]{6,50}(?:手术|患者|管理|治疗|麻醉|康复|外科|围术期)$/.test(lines[row - 1])) {
    printed = lines[row - 1] + printed;
  }
  const title = [labeled, pdfTitle, printed].filter((value) => typeof value === 'string' &&
    /[\u3400-\u9fff]{3}|[a-z]{3,}\s+[a-z]{3,}/i.test(value) && !/\.pdf$|^microsoft\s|[\uFFFD<>]/i.test(value))
    .map((value) => value.replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, '$1').replace(/\s+/g, ' ').trim())
    .find((value) => value.length >= 6 && value.length <= 240 && normalized(first).includes(normalized(value)));
  return { title, doi };
}

async function renderPage(pdf, page) {
  if (!Number.isSafeInteger(page) || page < 1 || page > Math.min(pdf.numPages, maxPages)) return null;
  const source = await pdf.getPage(page);
  const size = source.getViewport({ scale: 1 });
  const edge = Math.max(size.width, size.height);
  if (!Number.isFinite(edge) || edge > 14_400 || Math.min(size.width, size.height) < edge / 8 || edge < 1) return null;
  const viewport = source.getViewport({ scale: 1950 / edge });
  const width = Math.ceil(viewport.width);
  const height = Math.ceil(viewport.height);
  if (!Number.isSafeInteger(width * height) || width * height > 3_810_000) return null;
  const canvas = createCanvas(width, height);
  await source.render({ canvas, canvasContext: canvas.getContext('2d'), viewport, background: '#fff' }).promise;
  const jpeg = canvas.encodeSync('jpeg', 89);
  return jpeg.length <= 2 * 1024 * 1024 ? jpeg : null;
}

async function parse({ file, page }) {
  if (!Buffer.isBuffer(file) || file.length > 12 * 1024 * 1024) return null;
  const task = getDocument({
    data: new Uint8Array(file), isEvalSupported: false, useWasm: false, useWorkerFetch: false,
    maxImageSize: 16_000_000, canvasMaxAreaInBytes: 64_000_000, stopAtErrors: page !== undefined,
    disableFontFace: true, useSystemFonts: false, verbosity: 0,
    cMapPacked: true, cMapUrl: join(root, 'cmaps') + '/',
    standardFontDataUrl: join(root, 'standard_fonts') + '/',
  });
  try {
    const pdf = await task.promise;
    if (page !== undefined) return await renderPage(pdf, page);
    const pages = [];
    let remaining = maxText;
    let truncated = pdf.numPages > maxPages;
    for (let page = 1; page <= Math.min(maxPages, pdf.numPages); page++) {
      if (remaining <= 0) { truncated = true; break; }
      try {
        const source = await pdf.getPage(page);
        const text = pageText((await source.getTextContent()).items);
        source.cleanup();
        if (!text || text.length > remaining || /\uFFFD/.test(text)) truncated = true;
        if (text) pages.push({ page, text: text.slice(0, remaining) });
        remaining -= text.length;
      } catch {
        truncated = true;
      }
    }
    if (!pages.length) return { pageCount: pdf.numPages, pages, truncated: true };
    const metadata = await pdf.getMetadata().catch(() => null);
    const first = pages[0].page === 1 ? pages[0].text : '';
    return { pageCount: pdf.numPages, pages, truncated, ...firstPageMetadata(first, metadata?.info?.Title) };
  } finally {
    await task.destroy();
  }
}

// 单次请求、单次响应。父进程退出或主动取消时无需等待解析完成。
process.once('disconnect', () => process.exit(0));
process.once('message', async (input) => {
  const result = await parse(input).catch(() => null);
  if (process.connected) process.send(result, () => process.disconnect());
});
