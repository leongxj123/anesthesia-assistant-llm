import { createMetasoSearch, createSearchExecutor, SearchToolError } from './agent-tools';
import { normalizeDoi } from './citation-quality';
import { fetchSearchJson, publicPageUrl, SearchRequestError } from './search-request';
import type { EvidenceDocuments } from './evidence-documents';
import type { Citation, MetasoScope } from './types';

type PdfResult = EvidenceDocuments extends Map<string, infer T> ? T : never;

/** 此步只为检索提供真实摘录，不能代替写作前的题录匹配、逐句复核或原页比对。 */
async function pdfExcerpt(url: URL, signal: AbortSignal) {
  const requested = new URL(url);
  requested.hash = '';
  try {
    const pdf = await fetchSearchJson<PdfResult>('/api/literature-pdf', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({ url: requested.href }),
    }, 18_000);
    signal.throwIfAborted();
    if (!pdf || !/^https:\/\//i.test(pdf.url) || new URL(pdf.url).hostname !== requested.hostname ||
      !/^[a-f0-9]{64}$/.test(pdf.fingerprint) || !Number.isSafeInteger(pdf.pageCount) ||
      !Array.isArray(pdf.pages) || !pdf.pages.every(p => Number.isSafeInteger(p.page) &&
        p.page > 0 && p.page <= pdf.pageCount && typeof p.text === 'string')) return;
    const pages = pdf.pages.filter(p => /[a-z\u3400-\u9fff]/i.test(p.text));
    if (!pages.length) return;
    const target = Number(url.hash.match(/^#page=(\d+)$/i)?.[1]);
    const start = Math.max(0, pages.findIndex(p => p.page === target));
    const content = pages.slice(start).map(p => `【第 ${p.page} 页节选】\n${p.text.trim()}`).join('\n\n').slice(0, 6000);
    return { title: typeof pdf.title === 'string' ? pdf.title.trim() : '', doi: normalizeDoi(pdf.doi), content };
  } catch (err) {
    signal.throwIfAborted();
    if (err instanceof Error && err.name === 'AbortError') throw err;
    // 无文字层、下载异常等仍可尝试网页抓取。
  }
}

/** 一次发送内复用检索结果，离开本轮后不保留查询、凭证或结果。 */
export function createTurnSearch(options: {
  apiKey?: string;
  metasoKey?: string;
  scopes: MetasoScope[];
  signal: AbortSignal;
  notice: (message: string) => void;
}) {
  const { apiKey, metasoKey, scopes, signal, notice } = options;
  // 只在本轮内按完整 URL 复用。保留查询参数及 #1、#2 等片段，避免读到不同段落。
  const pageExcerpts = new Map<string, { title: string; content: string }>();
  async function request<T>(path: string, label: string, body: object, timeoutMs = 35_000) {
    try {
      return await fetchSearchJson<T>(path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal,
      }, timeoutMs);
    } catch (err) {
      signal.throwIfAborted();
      if (err instanceof Error && err.name === 'AbortError') throw err;
      const problem = err instanceof SearchRequestError ? err.message : '网络异常';
      const code = err instanceof SearchRequestError && err.receivedHttp ? `HTTP ${err.status}，` : '';
      if (path === '/api/deepseek-fetch') {
        if (err instanceof SearchRequestError && err.receivedHttp && err.status === 404) {
          throw new SearchToolError('部分网页未能提取正文（HTTP 404），请对照原文核实相关引用。');
        }
        throw new SearchToolError(`DeepSeek 未能读取网页正文（${code}${problem}），相关引用请对照原文核实。`);
      }
      throw new SearchToolError(`${label}失败，${code}${problem}`);
    }
  }

  return createSearchExecutor({
    metasoSearch: createMetasoSearch({ apiKey: metasoKey, scopes, signal, onNotice: notice }),
    async pubmedSearch(query) {
      const data = await request<{ articles: Citation[]; warnings?: string[] }>(
        '/api/pubmed', 'PubMed 检索', { query, maxResults: 8 }
      );
      if (!Array.isArray(data?.articles)) throw new SearchToolError('PubMed 返回格式异常');
      return {
        citations: data.articles.map((c) => ({ ...c, source: 'pubmed' as const })),
        warnings: data.warnings,
      };
    },
    async deepseekSearch(query, original) {
      const data = await request<{ articles: Citation[]; pageContents?: Record<string, string> }>('/api/deepseek-search', 'DeepSeek 检索', {
        query, ori_question: (original || '').slice(0, 128), count: 8, apiKey,
      });
      signal.throwIfAborted();
      if (!Array.isArray(data?.articles)) throw new SearchToolError('DeepSeek 返回格式异常');
      return data.articles.flatMap((c) => {
        const url = typeof c?.link === 'string' && publicPageUrl(c.link);
        if (!url || typeof c.title !== 'string') return [];
        const content = data.pageContents?.[c.link];
        if (typeof content === 'string' && content.trim() && content !== c.snippet) {
          const title = c.title === '无标题' ? '' : c.title.trim();
          pageExcerpts.set(url.href, { title, content: content.trim().slice(0, 6000) });
          if (pageExcerpts.size > 64) {
            const oldest = pageExcerpts.keys().next().value;
            if (oldest) pageExcerpts.delete(oldest);
          }
        }
        return [{ ...c, source: 'deepseek' as const }];
      });
    },
    async deepseekFetch(url) {
      signal.throwIfAborted();
      const page = publicPageUrl(url.trim());
      if (!page) throw new SearchToolError('已跳过无效或非公开的文献链接，相关引用请对照原文核实。');
      const deadline = Date.now() + 35_000;
      if (/\.pdf$/i.test(page.pathname)) {
        const excerpt = await pdfExcerpt(page, signal);
        signal.throwIfAborted();
        if (excerpt) return excerpt;
      }
      const cached = pageExcerpts.get(page.href);
      if (cached) return cached;
      const data = await request<{ title?: string; content?: string }>(
        '/api/deepseek-fetch', 'DeepSeek 网页读取', { url, apiKey }, deadline - Date.now()
      );
      if (typeof data?.content !== 'string' || !data.content.trim()) {
        throw new SearchToolError('DeepSeek 未返回可用网页正文，相关引用请对照原文核实。');
      }
      return { title: typeof data.title === 'string' ? data.title.trim() : '', content: data.content };
    },
  }, signal);
}
