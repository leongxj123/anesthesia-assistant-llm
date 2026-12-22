import type { Citation } from './types';
import { isWithdrawal, publicationPriority } from './citation-provenance';
export { citationProvenance, versionNotices } from './citation-provenance';

/** 只删除已知追踪参数。路径大小写、文献 ID 以及查询参数值可能区分不同文献。 */
export function normalizeCitationUrl(link?: string): string {
  if (!link?.trim()) return '';
  try {
    const url = new URL(link.trim());
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return '';
    for (const name of [...url.searchParams.keys()]) {
      if (/^(utm_|__cf_|gclid$|fbclid$|GD4njaLIcs7$)/i.test(name)) url.searchParams.delete(name);
    }
    url.searchParams.sort();
    const path = url.pathname.replace(/\/+$/, '');
    // 一些数据库把文章 ID 放在前端路由的 hash 中，普通页内锚点仍忽略。
    const route = /^#!?\//.test(url.hash) ? url.hash : '';
    return url.origin + path + url.search + route;
  } catch {
    return '';
  }
}

export function normalizeDoi(value?: string): string {
  if (!value) return '';
  let doi = value.trim().replace(/^doi\s*:\s*/i, '');
  try {
    if (/^https?:\/\/(?:dx\.)?doi\.org\//i.test(doi)) doi = decodeURIComponent(new URL(doi).pathname.slice(1));
  } catch {
    return '';
  }
  return /^10\.\d{4,9}\/[^\s<>"]+$/i.test(doi) && !/\p{Cc}/u.test(doi) ? doi.toLowerCase() : '';
}

export function isMediaCitation(c: Pick<Partial<Citation>, 'metasoScope' | 'link'>) {
  return c.metasoScope === 'image' || c.metasoScope === 'video' ||
    /\.(?:jpg|jpeg|png|gif|webp|bmp|mp4|webm)(?:[?#]|$)/i.test(c.link || '') ||
    /(?:bilibili\.com\/video|youtube\.com\/(?:watch|shorts)|youtu\.be\/)/i.test(c.link || '');
}

/** 只读明确标识文献的链接路径，不在参考文献表、查询串或检索摘录里猜 DOI。 */
export function doiOfUrl(link: string) {
  const canonical = normalizeDoi(link);
  if (canonical || !link) return canonical;
  try {
    const path = decodeURIComponent(new URL(link).pathname);
    const match = path.match(/\/doi\/(?:(?:abs|full|pdf|epdf)\/)?(10\.\d{4,9}\/[^/]+)$/i)
      || path.match(/\/article\/pdf\/preview\/(10\.\d{4,9}\/[^/]+)\.pdf$/i);
    return normalizeDoi(match?.[1]);
  } catch {
    return '';
  }
}

function titleKey(title: string) {
  // 保留范围、剂量、小数点、年号和版次，不能把不同阈值和临床分组归为同一篇。
  return cleanCitationTitle(title).normalize('NFKC').toLowerCase()
    .replace(/[\s.。]+$/g, '').replace(/[“”《》]/g, '').replace(/[–—‐‑]/g, '-')
    .replace(/\s*([,:;()])\s*/g, '$1').replace(/(?<=[\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, '');
}

function directPdf(link?: string) {
  if (!link || !normalizeCitationUrl(link)) return '';
  const url = new URL(link);
  // 不重排原地址的查询参数。它可能带签名，也用作原文窗口的缓存键。
  return url.protocol === 'https:' && /\.pdf$/i.test(url.pathname) ? link : '';
}

function identity(citation: Citation) {
  const url = normalizeCitationUrl(citation.link);
  const linkedPmid = url.match(/^https?:\/\/(?:pubmed\.ncbi\.nlm\.nih\.gov|(?:www\.)?ncbi\.nlm\.nih\.gov\/pubmed)\/(\d+)(?:\?|$)/i)?.[1];
  const pmid = citation.pmid?.trim().match(/^\d+$/)?.[0] || linkedPmid;
  const linkedDoi = doiOfUrl(url);
  const doi = normalizeDoi(citation.doi) || linkedDoi;
  const conflict = (linkedPmid && linkedPmid !== pmid) || (linkedDoi && linkedDoi !== doi);
  const title = titleKey(citation.pdfTitle || citation.title);
  const year = citation.date?.match(/(?:19|20)\d{2}/)?.[0];
  const journal = citation.journal && !/^秘塔|^DeepSeek/i.test(citation.journal) ? titleKey(citation.journal) : '';
  const author = titleKey(citation.authors?.[0] || '');
  const pdf = citation.pdfStatus === 'mismatch' ? '' : normalizeCitationUrl(directPdf(citation.pdfUrl) || directPdf(citation.link));
  return { pmid, doi, url, pdf, title, year, journal, author, conflict,
    printed: !!citation.pdfTitle, media: isMediaCitation(citation) };
}

type Identity = ReturnType<typeof identity>;
function matchKind(a: Identity, b: Identity) {
  if (a.media !== b.media || a.conflict || b.conflict) return;
  if (a.media) return a.url && a.url === b.url ? 'url' : undefined;
  if (a.pmid && b.pmid && a.pmid !== b.pmid) return;
  if (a.doi && b.doi && a.doi !== b.doi) return;
  if ((a.pmid && a.pmid === b.pmid) || (a.doi && a.doi === b.doi)) return 'id';
  if (a.url && a.url === b.url) return 'url';
  if (a.pdf && a.pdf === b.pdf) return 'pdf';
  if (!a.title || a.title !== b.title || titleWeight(a.title) < 24) return;
  // PDF 首页完整长题名与另一条具 DOI 的出版题录完全一致时，可能是同篇的网络首发版。
  if (titleWeight(a.title) >= 64 && ((a.printed && b.doi) || (b.printed && a.doi)) &&
      !(a.author && b.author && a.author !== b.author) &&
      !(a.year && b.year && Math.abs(Number(a.year) - Number(b.year)) > 1)) return 'title';
  if ((a.year && b.year && a.year !== b.year) || (a.author && b.author && a.author !== b.author) ||
    (a.journal && b.journal && a.journal !== b.journal)) return;
  // 题名相同仍可能是另一篇文章。还需首位作者或同刊同年佐证，且不交换摘要和编号。
  if ((a.author && a.author === b.author) || (a.journal && a.journal === b.journal && a.year && a.year === b.year)) {
    return 'title';
  }
}

export function sameCitation(a: Citation, b: Citation): boolean {
  return !!matchKind(identity(a), identity(b));
}

const LOW_QUALITY_LINK =
  /libproxy|\/search\?|semanticscholar\.org\/search|s\.wanfangdata\.com\.cn\/paper\?q=|cqvip\.com\/search|google\.com\/search|bing\.com\/search|__cf_chl|cf_chl_tk|challenge-platform|emorysurgicalfocus\.com|asahq\.org\/education.*sample|ace-23a-sample/i;

const ACTION_TITLE = /^(?:(?:在线|全文|文档|pdf)?(?:下载|预览|阅读)(?:全文|pdf|附件)?|(?:view|download|open)(?: full text)?(?: pdf)?|full text|pdf)$/i;

/** 清洗标题中的 HTML / markdown 噪声 */
export function cleanCitationTitle(title?: string): string {
  if (!title) return '';
  return title
    .replace(/<\/?[a-z][a-z0-9]*(?:\s+[^<>]*)?\/?>/gi, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 标题有效长度：汉字按 2 计，避免误杀短中文题名 */
function titleWeight(title: string): number {
  const t = cleanCitationTitle(title).replace(/\s/g, '');
  let w = 0;
  for (const ch of t) {
    w += /[\u4e00-\u9fa5]/.test(ch) ? 2 : 1;
  }
  return w;
}

/**
 * 判断是否为低质量引用（链接垃圾、标题过短/乱码、明显非文献页）
 */
export function isJunkCitation(citation: Citation): boolean {
  const link = citation.link || '';
  if (!normalizeCitationUrl(link) || LOW_QUALITY_LINK.test(link)) return true;

  const title = cleanCitationTitle(citation.title);
  const { pmid, doi, conflict } = identity(citation);
  if (!title || ACTION_TITLE.test(title) || conflict ||
      /(?:政府采购|公开招标文件|中标公告|采购招标|招标公告|投标邀请书|竞争性磋商公告)/.test(title)) return true;

  // 仍含大量 HTML 残留或控制字符
  if (/<\/?[a-z][^>]*>|style\s*=|margin-left/i.test(citation.title || '')) return true;

  // 秘塔学术外的条目（文库/图/视频）中文标题常很短，放宽长度门槛
  if (
    citation.source === 'metaso' &&
    (citation.metasoScope === 'image' ||
      citation.metasoScope === 'video' ||
      citation.metasoScope === 'document')
  ) {
    return titleWeight(title) < 6;
  }

  // 有可靠编号的短标题可保留。仍需通过主题相关性筛选。
  if (titleWeight(title) < (pmid || doi ? 6 : 18)) return true;
  if (
    /^(pharmacology|annals of internal medicine®?|system maintenance|new in clinical documents)$/i.test(
      title
    )
  ) {
    return true;
  }

  // 文件名式碎片标题
  if (/^[A-Z]\d{1,3}-\d{1,3}\.?$/i.test(title)) return true;

  return false;
}

/** 标题和摘录分开，避免用标题重复填充 “摘要” 导致模型误以为取得了原文。 */
export function enrichCitationSnippets(citations: Citation[]): Citation[] {
  return citations.map((c) => {
    const title = cleanCitationTitle(c.title);
    const snippet = c.snippet?.trim();
    return {
      ...c,
      title,
      snippet: snippet && snippet !== title ? snippet : c.abstract?.trim().slice(0, 1200) || undefined,
    };
  });
}

function recordScore(c: Citation) {
  // 有撤稿标记时不可用网页转载覆盖它，否则后续筛选将失去撤稿信号。
  if (isWithdrawal(c)) return 100;
  if (!c.title || ACTION_TITLE.test(c.title)) return -100;
  if (c.pdfStatus === 'mismatch') return -50;
  return (c.abstract?.trim() ? 12 : c.snippet?.trim() ? 3 : 0) +
    (c.source === 'pubmed' ? 2 : 0) + (c.doi || c.pmid ? 1 : 0) +
    (c.pdfStatus === 'read' || c.pdfStatus === 'partial' ? 2 : 0) + publicationPriority(c);
}

function mergeMetadata(first: Citation, other: Citation, fixed: boolean, match: ReturnType<typeof matchKind>): Citation {
  const [a, b] = !fixed && recordScore(other) > recordScore(first) ? [other, first] : [first, other];
  if (match === 'title' || isMediaCitation(a)) return a;
  // 旧条目已有正文证据时，补检不得更换原摘录或把其他来源的检索片段接到它名下。
  const pdf = !fixed && b.pdfStatus !== 'mismatch' && a.pdfStatus !== 'mismatch' &&
    a.pdfStatus !== 'read' && a.pdfStatus !== 'partial' &&
    (b.pdfStatus === 'read' || b.pdfStatus === 'partial' || (!a.pdfUrl && !directPdf(a.link)))
    ? directPdf(b.pdfUrl) || directPdf(b.link) : '';
  const abstract = a.abstract || (!a.snippet && match === 'id' ? b.abstract : undefined);
  // 相同检索服务可能收录多家转载站，不能把一个网页的署名、更新日期移给另一个页面。
  const samePage = a.source === b.source && !!normalizeCitationUrl(a.link) &&
    normalizeCitationUrl(a.link) === normalizeCitationUrl(b.link);
  const useMetadata = samePage || (a.source === 'pubmed' && b.source === 'pubmed');
  // 搜索摘要常先于网页正文返回。只在本轮、完全相同的网址上使用后续取得的正文节选。
  const usePageExcerpt = !fixed && !a.pageExcerpt && !a.abstract && !a.excerptOmitted &&
    a.source === 'deepseek' && b.source === 'deepseek' && a.link === b.link && b.pageExcerpt &&
    b.snippet?.trim() && !b.excerptOmitted && !isWithdrawal(a);
  return {
    ...a,
    ...(usePageExcerpt && { snippet: b.snippet, pageExcerpt: true }),
    ...(pdf && { pdfUrl: pdf, pdfStatus: b.pdfStatus, pdfTitle: b.pdfTitle }),
    pmid: a.pmid || b.pmid,
    doi: a.doi || b.doi,
    date: a.date || (useMetadata ? b.date : undefined),
    journal: a.journal || (b.source === 'pubmed' ? b.journal : undefined),
    authors: a.authors?.length ? a.authors : useMetadata ? b.authors : undefined,
    publicationTypes: a.publicationTypes?.length ? a.publicationTypes : b.publicationTypes,
    abstract,
  };
}

function combine(existing: Citation[], incoming: Citation[], limit: number): Citation[] {
  const out = existing.map((c) => ({ ...c }));
  const keys = out.map(identity);
  for (const citation of incoming) {
    const id = identity(citation);
    if (id.conflict || (!id.url && !id.pmid && !id.doi)) continue;
    const row = { ...citation, title: cleanCitationTitle(citation.title) };
    if (id.doi) row.doi = id.doi;
    if (id.pmid) row.pmid = id.pmid;
    const matches = keys.map((key) => matchKind(key, id));
    const index = matches.findIndex((match) => match && match !== 'title');
    const target = index >= 0 ? index : matches.indexOf('title');
    if (target < 0) {
      if (out.length < limit) {
        out.push(row);
        keys.push(id);
      }
      continue;
    }
    out[target] = mergeMetadata(out[target], row, target < existing.length, matches[target]);
    keys[target] = identity(out[target]);
    // 后到的记录同时提供 PMID、DOI 时，可连接先前只有单一标识的两条记录。
    for (let j = keys.length - 1; j > target && j >= existing.length; j--) {
      const match = matchKind(keys[target], keys[j]);
      if (!match || match === 'title') continue;
      out[target] = mergeMetadata(out[target], out[j], target < existing.length, match);
      keys[target] = identity(out[target]);
      out.splice(j, 1);
      keys.splice(j, 1);
    }
  }
  return out;
}

export function dedupeCitationsByUrl(citations: Citation[]): Citation[] {
  return combine([], citations, Infinity);
}

/** 补检只能补齐元数据或追加条目，已有编号（包括历史重复项）保持原位。 */
export function appendCitationsPreserveOrder(
  existing: Citation[],
  incoming: Citation[],
  maxTotal = 16
): Citation[] {
  return combine(existing, incoming.filter((c) => !isJunkCitation(c)), maxTotal);
}
