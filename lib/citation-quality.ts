import type { Citation } from './types';

/** 规范化链接：去 hash/query 噪声，便于同一 PDF 去重 */
export function normalizeCitationUrl(link?: string): string {
  if (!link) return '';
  try {
    const u = new URL(link);
    u.hash = '';
    // 去掉追踪/挑战参数，保留路径主体
    const drop = new Set([
      'utm_source',
      'utm_medium',
      'utm_campaign',
      '__cf_chl_tk',
      '__cf_chl_rt_tk',
      'GD4njaLIcs7',
    ]);
    [...u.searchParams.keys()].forEach((k) => {
      if (drop.has(k) || k.startsWith('utm_') || k.startsWith('__cf_')) {
        u.searchParams.delete(k);
      }
    });
    const path = u.pathname.replace(/\/+$/, '');
    return `${u.protocol}//${u.host}${path}`.toLowerCase();
  } catch {
    return link
      .split('#')[0]
      .split('?')[0]
      .replace(/\/+$/, '')
      .toLowerCase();
  }
}

const LOW_QUALITY_LINK =
  /libproxy|\/search\?|semanticscholar\.org\/search|s\.wanfangdata\.com\.cn\/paper\?q=|cqvip\.com\/search|google\.com\/search|bing\.com\/search|__cf_chl|cf_chl_tk|challenge-platform|emorysurgicalfocus\.com|asahq\.org\/education.*sample|ace-23a-sample/i;

/** 清洗标题中的 HTML / markdown 噪声 */
export function cleanCitationTitle(title?: string): string {
  if (!title) return '';
  return title
    .replace(/<[^>]+>/g, ' ')
    .replace(/&\w+;/g, ' ')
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
  if (!link || LOW_QUALITY_LINK.test(link)) return true;

  const title = cleanCitationTitle(citation.title);
  if (!title) return true;

  // 仍含大量 HTML 残留或控制字符
  if (/[<>]|style\s*=|margin-left/i.test(citation.title || '')) return true;

  // 秘塔学术外的条目（文库/图/视频）中文标题常很短，放宽长度门槛
  if (
    citation.source === 'metaso' &&
    (citation.metasoScope === 'image' ||
      citation.metasoScope === 'video' ||
      citation.metasoScope === 'document')
  ) {
    return titleWeight(title) < 6;
  }

  // 过短或占位标题（约 <9 个汉字或 <18 个拉丁字符）
  if (titleWeight(title) < 18) return true;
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

/**
 * 保证每条文献都有可核对文本：无 snippet 时用标题顶上，避免模型以「摘录为空」为由不挂编号。
 */
export function enrichCitationSnippets(citations: Citation[]): Citation[] {
  return citations.map((c) => {
    const title = cleanCitationTitle(c.title) || (c.title || '').trim();
    const snip = (c.snippet || '').trim();
    if (snip.length >= 24) {
      return { ...c, title: title || c.title, snippet: snip };
    }
    const merged = [title, snip].filter(Boolean).join(' — ').trim();
    return {
      ...c,
      title: title || c.title,
      snippet: merged || snip || title,
    };
  });
}

export function dedupeCitationsByUrl(citations: Citation[]): Citation[] {
  const seen = new Set<string>();
  const out: Citation[] = [];
  for (const c of citations) {
    const key = normalizeCitationUrl(c.link) || cleanCitationTitle(c.title).toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({
      ...c,
      title: cleanCitationTitle(c.title) || c.title,
    });
  }
  return out;
}

/**
 * 在已有文献池末尾追加新条目，**不重排、不改写既有 1..n 编号**。
 * 补检索后若整体重过滤，正文里的 [参考文献 k] 会指错篇并被 grounding 误删。
 */
export function appendCitationsPreserveOrder(
  existing: Citation[],
  incoming: Citation[],
  maxTotal = 16
): Citation[] {
  const out = existing.map((c) => ({
    ...c,
    title: cleanCitationTitle(c.title) || c.title,
  }));
  const seen = new Set(
    out.map((c) => normalizeCitationUrl(c.link) || cleanCitationTitle(c.title).toLowerCase())
  );
  for (const c of incoming) {
    if (out.length >= maxTotal) break;
    if (isJunkCitation(c)) continue;
    const key = normalizeCitationUrl(c.link) || cleanCitationTitle(c.title).toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({
      ...c,
      title: cleanCitationTitle(c.title) || c.title,
    });
  }
  return out;
}
