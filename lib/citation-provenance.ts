import type { Citation } from './types';

const GUIDE = /指南|共识|专家意见|\b(?:guidelines?|consensus statement|consensus recommendations?)\b/i;
const EXPLANATION = /解读|述评|点评|评述|读后感|新闻|转载|盘点|指南(?:评价|评析|比较)|\b(?:comment(?:ary)? on|commentary|editorial|interpretation of|perspectives? on|news|highlights of)\b/i;
const SUMMARY = /执行摘要|执行概要|\bexecutive summary\b/i;

function kind(c: Citation) {
  const publication = c.publicationTypes || [];
  const typed = (pattern: RegExp) => publication.some((item) => pattern.test(item.trim()));
  if (typed(/^(?:Retracted Publication|Retraction of Publication|Expression of Concern)$/i) ||
    /^(?:撤稿|撤回声明|retracted\s*[:：]|retraction (?:of|note))/i.test(c.title)) return 'withdrawal';
  if (typed(/^(?:Published Erratum|Corrected and Republished Article)$/i) ||
    /^(?:勘误|更正|erratum|corrigendum|correction\s*[:：])/i.test(c.title)) return 'correction';
  if (typed(/^(?:editorial|comment|letter|news)$/i) || EXPLANATION.test(c.title)) return 'commentary';
  if (/^https?:\/\/(?:mp\.weixin\.qq\.com|(?:www\.)?zhihu\.com|(?:\w+\.)?dxy\.cn)\//i.test(c.link)) return 'web';
  if (typed(/^(?:guideline|practice guideline|consensus statement|consensus development conference)$/i)) {
    return SUMMARY.test(c.title) ? 'summary' : 'guideline';
  }
  if (typed(/^(?:systematic review|meta-analysis)$/i) ||
    /系统综述|系统评价|\b(?:systematic review|meta-analysis)\b/i.test(c.title)) return 'synthesis';
  if (typed(/^(?:randomized controlled trial|clinical trial|observational study)$/i)) return 'study';
  if (typed(/^review$/i) || /综述|\breview of\b/i.test(c.title)) return 'review';
  if (GUIDE.test(c.pdfTitle || c.title)) return SUMMARY.test(c.pdfTitle || c.title) ? 'summary' : 'guideline';
  return 'other';
}

/** 题录线索不证明已读全文，也不等于证据等级。 */
export function citationProvenance(c: Citation): string {
  const labels = {
    withdrawal: '撤稿或关注声明，勿作推荐依据',
    correction: '更正相关记录，需核对版本',
    commentary: '解读 / 评论',
    web: '网络文章',
    summary: '指南执行摘要',
    guideline: '指南 / 共识题录',
    synthesis: '系统综述 / 荟萃分析',
    study: '临床研究题录',
    review: '综述题录',
    other: c.source === 'pubmed' || c.pmid ? 'PubMed 题录' : c.doi ? '含 DOI 的题录' :
      /\.pdf(?:[?#]|$)/i.test(c.link) ? 'PDF 文档' : '检索条目',
  };
  return labels[kind(c)];
}

export function isWithdrawal(c: Citation) {
  return kind(c) === 'withdrawal';
}

/** 仅在主题相关性过关后排序。不能单靠标题里的“指南”判断出处。 */
export function publicationPriority(c: Citation): number {
  switch (kind(c)) {
    case 'withdrawal': return -5;
    case 'commentary':
    case 'web': return -2;
    case 'guideline':
    case 'summary':
      return c.publicationTypes?.length || c.doi || c.pmid ? 1.5 : 0;
    case 'synthesis':
    case 'study': return 1;
    default: return 0;
  }
}

const EDITION = /第\s*[一二三四五六七八九十百\d]+\s*版|\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\d+(?:st|nd|rd|th))\b(?=\s+(?:edition|consensus|guidelines?))/i;
const YEAR = /(?:19|20)\d{2}/;

/** 只比较去掉版次、年份、执行摘要等标记后题名完全一致的指南。 */
export function versionNotices(citations: Citation[]): string[] {
  const groups = new Map<string, Array<{ number: number; edition?: string; year?: string }>>();
  citations.forEach((c, i) => {
    if (!['guideline', 'summary'].includes(kind(c))) return;
    const title = (c.pdfTitle || c.title).normalize('NFKC').toLowerCase();
    const edition = title.match(EDITION)?.[0].replace(/\s+/g, '');
    const year = title.match(YEAR)?.[0] || (c.source === 'pubmed' ? c.date?.match(YEAR)?.[0] : undefined);
    if (!edition && !year) return;
    const key = title.replace(EDITION, '').replace(SUMMARY, '')
      .replace(/(?:19|20)\d{2}(?:年)?(?:修订版|更新版|版)?/g, '')
      .replace(/[\s.,:：。()《》\[\]—–-]/g, '');
    if (key.length < 8) return;
    const entries = groups.get(key) || [];
    entries.push({ number: i + 1, edition, year });
    groups.set(key, entries);
  });
  const notices: string[] = [];
  for (const entries of groups.values()) {
    const editions = new Set(entries.map((e) => e.edition).filter(Boolean));
    const years = new Set(entries.map((e) => e.year).filter(Boolean));
    if (editions.size < 2 && years.size < 2) continue;
    const ids = entries.map((e) => e.number).join('、');
    const label = editions.size > 1 ? '版次标记' : '题录年份';
    notices.push(`第 ${ids} 篇指南题名相近，${label}不同。请分别核对适用范围与更新声明，不能据此确认替代关系。`);
  }
  return notices;
}
