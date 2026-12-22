import type { Citation, EvidenceCheck } from './types';
import { doiOfUrl, normalizeDoi, normalizeCitationUrl } from './citation-quality';
import { extractClaimTerms } from './citation-grounding';
import { extractQueryTerms, containsSearchTerm } from './relevance-filter';
import { fetchSearchJson } from './search-request';

interface PdfPage { page: number; text: string }
interface PdfDocument {
  url: string;
  fingerprint: string;
  pageCount: number;
  pages: PdfPage[];
  truncated: boolean;
  doi?: string;
  title?: string;
}
export type EvidenceDocuments = Map<string, PdfDocument>;
export interface Passage {
  basis: Exclude<EvidenceCheck['basis'], 'none'>;
  text: string;
  page?: number;
}

// 只用标识符或可复现的长文字比对归属。不要把检索站的半截 PDF 正文当作正式题名。
function matchesRecord(citation: Citation, pdf: PdfDocument) {
  const expected = normalizeDoi(citation.doi) || doiOfUrl(citation.link);
  const actual = normalizeDoi(pdf.doi);
  if (expected && actual) return expected === actual;
  const compact = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s《》：“”"'()。,.:_—–-]/g, '');
  const title = compact(citation.title);
  const printed = compact(pdf.title || '');
  const head = compact(pdf.pages.find(p => p.page === 1)?.text || '').slice(0, 3000);
  if (title.length >= 8 && (head.includes(title) || (printed.length >= 8 && title.includes(printed)))) return true;
  if (printed && (expected || citation.pmid || /(?:专家共识|指南|专家意见|guidelines?|consensus)\s*(?:[（(]?\d{4}[）)]?)?$/i.test(citation.title))) {
    return false;
  }
  // 直链和具有唯一下载文件的索引可能没有题名，必须还原至少一段长原文。
  const body = compact(pdf.pages.map(p => p.text).join('\n'));
  const excerpt = compact((citation.abstract || citation.snippet || '').slice(0, 2400));
  return (title.length >= 16 && body.includes(title)) ||
    (excerpt.match(/.{24}/gu) || []).some(part => body.includes(part));
}

function documentLink(c: Citation): string | undefined {
  try {
    const url = new URL(c.pdfUrl || c.link);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return;
    if (!/\.pdf$|\/article\/doi\//i.test(url.pathname) &&
        !(/^(?:www\.)?hnysfww\.com$/i.test(url.hostname) &&
          /^\/(?:mobile\/)?article\.php$/.test(url.pathname) && /^\d+$/.test(url.searchParams.get('id') || ''))) return;
    url.hash = '';
    return url.href;
  } catch {
    return;
  }
}

/** PDF 文本只留在本轮内存。每次重查都重新取文，历史记录只保存实际采用的短引句。 */
export async function readEvidenceDocuments(citations: Citation[], signal: AbortSignal,
  onProgress?: (done: number, total: number) => void) {
  const documents: EvidenceDocuments = new Map();
  const batch = new Map<string, Citation[]>();
  const items = citations.map((item) => {
    const c = { ...item };
    delete c.pdfStatus;
    delete c.pdfTitle;
    const url = documentLink(c);
    if (url) {
      if (!batch.has(url)) batch.set(url, []);
      batch.get(url)!.push(c);
      c.pdfStatus = 'unavailable';
    }
    return c;
  });
  const tasks = [...batch].slice(0, 12);
  const total = tasks.length;
  let done = 0;
  if (total && !signal.aborted) onProgress?.(0, total);
  const deadline = Date.now() + 26_000;
  async function readNext() {
    while (tasks.length && Date.now() < deadline) {
      signal.throwIfAborted();
      const [url, records] = tasks.shift()!;
      try {
        const pdf = await fetchSearchJson<PdfDocument>('/api/literature-pdf', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
          body: JSON.stringify({ url }),
        }, Math.min(20_000, deadline - Date.now()));
        if (!normalizeCitationUrl(pdf.url) || !pdf.url.startsWith('https://') ||
            !/^[a-f0-9]{64}$/.test(pdf.fingerprint) || !Array.isArray(pdf.pages) || !pdf.pages.every(p =>
              Number.isSafeInteger(p.page) && p.page > 0 && typeof p.text === 'string')) continue;
        const doi = normalizeDoi(pdf.doi);
        for (const c of records) {
          if (pdf.pages.length && !matchesRecord(c, pdf)) {
            c.pdfStatus = 'mismatch';
            continue;
          }
          c.pdfUrl = pdf.url;
          c.pdfTitle = pdf.title;
          c.pdfStatus = pdf.truncated ? 'partial' : 'read';
          if (doi) c.doi = doi;
          if (pdf.title && !c.pmid && !c.abstract) c.title = pdf.title;
          if (c.snippet && pdf.pages.length) {
            // 保留历史检索记录，无法在原页复现的摘录不再展示、注入模型或导出。
            const compact = (s: string) => s.normalize('NFKC').replace(/\s+/g, '');
            const excerpt = compact(c.snippet);
            c.excerptOmitted = !pdf.pages.some(p => compact(p.text).includes(excerpt));
          }
          documents.set(pdf.url, pdf);
        }
      } catch {
        signal.throwIfAborted();
        // 单个不可访问的文件不阻断其余文献，也不把失败当成已读。
      } finally {
        if (!signal.aborted) onProgress?.(++done, total);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(tasks.length, 3) }, readNext));
  signal.throwIfAborted();
  return { citations: items, documents };
}

/** 转载资料只有在题名、年份和多处长段落都吻合时才从写作候选中移除，绝不移植其摘录。 */
export function preferOriginals(input: Citation[], docs: EvidenceDocuments): Citation[] {
  const compact = (s: string) => s.normalize('NFKC').toLowerCase()
    .replace(/[\s。，,;；:：()（）\[\]《》、*#]/g, '');
  const originals = input.flatMap(source => {
    const pdf = source.pdfUrl && docs.get(source.pdfUrl);
    if (!pdf || !pdf.pages.length || !pdf.title || source.pdfStatus === 'mismatch') return [];
    const title = compact(pdf.title);
    if (title.length < 7) return [];
    const body = compact(pdf.pages.map(p => p.text).join('\n'));
    const firstPage = pdf.pages.find(p => p.page === 1)?.text || '';
    return [{ source, body, title, firstPage }];
  });
  const retained = input.filter(c => {
    if (c.pmid || c.doi || c.abstract || c.pdfStatus === 'read' || c.pdfStatus === 'partial' ||
        !c.snippet || /解读|评述|比较|评论|与.*区别/.test(c.title)) return true;
    const title = compact(c.title);
    const year = c.title.match(/(?:19|20)\d{2}/)?.[0];
    const samples = compact(c.snippet.slice(0, 3500)).match(/.{28}/gu);
    if (!samples || samples.length < 3) return true;
    return !originals.some(o => {
      if (!title.includes(o.title) || year && !o.firstPage.includes(year)) return false;
      const shared = new Set(samples.filter(s => o.body.includes(s)));
      return shared.size >= 3 && shared.size >= samples.length * 0.4;
    });
  });
  const preferred = new Set(originals.map(o => o.source));
  return retained.sort((a, b) => Number(preferred.has(b)) - Number(preferred.has(a)));
}

function requestedLocations(query: string) {
  const patterns: RegExp[] = [];
  for (const match of query.normalize('NFKC').matchAll(
    /(推荐意见|推荐条目|推荐|表格?|章节|条款|recommendations?|tables?|sections?)\s*(?:第|No\.?)?\s*(\d+(?:\.\d+)*(?:\s*[,、和及与]\s*\d+(?:\.\d+)*)*)/gi
  )) {
    const name = match[1].replace(/s$/i, '').replace(/^推荐.*$/, '推荐(?:意见|条目)?').replace(/^表格$/, '表(?:格)?');
    for (const n of match[2].match(/\d+(?:\.\d+)*/g) || []) {
      patterns.push(new RegExp(name + '(?:第|No\\.?)?' + n.replaceAll('.', '\\.') + '(?!\\d|\\.\\d)', 'i'));
      if (patterns.length >= 12) return patterns;
    }
  }
  return patterns;
}

/** 仅用于排序。任何匹配分数都不能决定核对结论。 */
function selectWindows(pages: PdfPage[], query: string, count: number): PdfPage[] {
  const locations = requestedLocations(query);
  const tokens = [...new Set([...extractQueryTerms(query), ...extractClaimTerms(query),
    ...(query.match(/\d+(?:\.\d+)?%?/g) || [])])].map(t => t.toLowerCase())
    .filter(t => t.length <= 38).slice(0, 84);
  const pieces: Array<PdfPage & { start: number; score: number }> = [];
  for (const { page, text } of pages) {
    for (let start = 0; start < text.length; start += 510) {
      const raw = text.slice(start, start + 780);
      const lower = raw.toLowerCase().replace(/(?<=\p{Script=Han})\s+(?=\p{Script=Han})/gu, '');
      const compact = lower.normalize('NFKC').replace(/\s/g, '');
      const priority = locations.filter(re => re.test(compact)).length * 1000;
      const score = tokens.reduce((sum, term) => sum + (containsSearchTerm(lower, term)
        ? Math.min(8, term.length) : 0), priority);
      pieces.push({ page, start, score, text: raw });
      if (start + 780 >= text.length) break;
    }
  }
  const best: typeof pieces = [];
  for (const piece of pieces.sort((a, b) => b.score - a.score)) {
    if (best.some(p => p.page === piece.page && Math.abs(p.start - piece.start) < 780)) continue;
    best.push(piece);
    if (best.length === count) break;
  }
  return best.map(({ page, text }) => ({ page, text }));
}

export function evidencePassages(c: Citation, docs: EvidenceDocuments, query: string): Passage[] {
  if (c.pdfStatus === 'mismatch') return [];
  const pages = c.pdfUrl ? docs.get(c.pdfUrl)?.pages : undefined;
  if (pages?.length) {
    return selectWindows(pages, query, 3).map(p => ({ ...p, basis: 'pdf' }));
  }
  const abstract = c.abstract?.trim();
  const text = abstract || (!c.excerptOmitted && c.snippet?.trim());
  if (!text || text === c.title.trim()) return [];
  const fragments = text.length > 2700
    ? selectWindows([{ page: 1, text }], query, 3).map(p => p.text) : [text];
  return fragments.map(text => ({ text, basis: abstract ? 'abstract' : 'snippet' }));
}

/** 写作与一般事实复核只看同一份原文窗口，避免把错误的检索摘录和 PDF 混用。 */
export function writingEvidence(citations: Citation[], docs: EvidenceDocuments, query: string): Citation[] {
  return citations.map(c => {
    if (c.pdfStatus === 'mismatch') return { ...c, abstract: undefined, snippet: undefined };
    if (!c.pdfUrl || !docs.get(c.pdfUrl)?.pages.length) {
      // 网页的开头和结尾常为导航或页脚。写作时取与问题最相关的连续窗口，核对时仍用原摘录。
      if (c.pageExcerpt && !c.excerptOmitted && !c.abstract && c.snippet && c.snippet.length > 800) {
        const [piece] = selectWindows([{ page: 1, text: c.snippet }], query.slice(0, 1200), 1);
        if (piece) return { ...c, snippet: piece.text };
      }
      return c;
    }
    const pieces = evidencePassages(c, docs, query.slice(0, 1200));
    return { ...c, abstract: undefined, excerptOmitted: false, snippet: pieces.map(
      p => '【PDF 第 ' + p.page + ' 页节选】\n' + p.text
    ).join('\n\n') };
  });
}
