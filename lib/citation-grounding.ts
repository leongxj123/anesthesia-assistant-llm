import { parseRefIndices, UNGROUNDED_SOURCE_LABEL } from './citation-utils';
import type { Citation } from './types';
import { containsSearchTerm, extractQueryTerms } from './relevance-filter';

/** 保留范围与单位，避免 2 mg 被 12 mg、2 小时被 2 天误命中。 */
export function extractClaimAnchors(claim: string): string[] {
  const raw = claim?.match(
    /(?<![a-z0-9.])\d+(?:\.\d+)?(?:\s*(?:%|％)?\s*(?:[~\-～—–至到]|to)\s*\d+(?:\.\d+)?)?\s*(?:%|％|mmHg|(?:mg|[μµu]g|mcg|ml|g\b)(?:\s*\/\s*(?:kg|min|h|天|日|分钟|小时)){0,2}|kg|h(?:ours?|rs?)?\b|mins?\b|minutes?\b|days?\b|weeks?\b|天|周|小时|分钟|次\/日|次)?/gi
  ) || [];
  return [...new Set(raw.map((n) =>
    n.toLowerCase().replace(/\s+/g, '').replace(/[～—–至到]|to|-/g, '~').replace(/％/g, '%')
  ))];
}

const STOP = new Set(
  [
    '的',
    '了',
    '与',
    '和',
    '或',
    '及',
    '等',
    '为',
    '在',
    '是',
    '有',
    '无',
    '按',
    '将',
    '对',
    '可',
    '需',
    '应',
    '并',
    '其',
    '本',
    '该',
    '此',
    '若',
    '则',
    '以',
    '从',
    '到',
    '于',
    '上',
    '下',
    '不',
    '也',
    '都',
    '很',
    '更',
    '已',
    '还',
    '又',
    '而',
    '被',
    '把',
    '让',
    '用',
    '做',
    '请',
    '见',
    '如',
    '患者',
    '建议',
    '依据',
    '结论',
    '要点',
    '参考文献',
    '来源',
    'skill',
    '内置',
    '知识',
    '未核',
    '最新',
    '证据',
    '不足',
    '未核实',
  ].map((s) => s.toLowerCase())
);

/** 主张中的主题词（中文滑窗 + 英文词） */
export function extractClaimTerms(claim: string): string[] {
  if (!claim?.trim()) return [];
  const terms: string[] = [];
  const cleaned = claim.replace(/\[(?:参考文献\s*[^\]]+|来源\s*[:：][^\]]+)\]/g, ' ');

  const cnSeqs = cleaned.match(/[\u4e00-\u9fa5]+/g) || [];
  for (const seq of cnSeqs) {
    for (let n = Math.min(6, seq.length); n >= 2; n--) {
      for (let i = 0; i + n <= seq.length; i++) {
        const t = seq.slice(i, i + n);
        if (!STOP.has(t)) terms.push(t);
      }
    }
  }
  const en = cleaned.match(/[A-Za-z][A-Za-z0-9\-]{2,}/g) || [];
  for (const t of en) {
    const low = t.toLowerCase();
    if (!STOP.has(low)) terms.push(low);
  }
  return [...new Set(terms)].sort((a, b) => b.length - a.length).slice(0, 40);
}

function measureKey(value: string): string {
  return value
    .replace(/%~(?=[\d.]+%$)/g, '~')
    .replace(/(?:hours?|hrs?|小时)$/, 'h')
    .replace(/(?:minutes?|mins?|分钟)$/, 'min')
    .replace(/days?$/, '天')
    .replace(/weeks?$/, '周')
    .replace(/(?:µg|μg|mcg)(?=\/|$)/, 'ug');
}

function claimMeasures(claim: string): string[] {
  // 年龄、病例中的 %pred 以及列表序号不要求在论文中复现。
  const text = claim.replace(/^\s*\d+(?:[、)]|\.(?!\d))\s*|\d+(?:\.\d+)?\s*(?:岁|[%％]\s*pred\b)/gi, ' ');
  return extractClaimAnchors(text).filter((a) => /[^\d.]/.test(a)).map(measureKey);
}

/** 在原始摘要或摘录中定位最相关的句子。词面匹配只供查证，不能证明结论正确。 */
export function locateCitationPassage(claim: string, citation: Citation): string | null {
  const excerpt = citation.abstract?.trim() || (!citation.excerptOmitted && citation.snippet?.trim()) || '';
  if (!excerpt || excerpt === citation.title.trim() || !claim.trim()) return null;
  const measures = claimMeasures(claim);
  const terms = [...new Set([...extractClaimTerms(claim), ...extractQueryTerms(claim)])]
    .filter((term) => term.length >= 2).map((term) => term.toLowerCase());
  const sentences = excerpt.split(/(?<=[。！？])|(?<=[.!?])\s+|\n+/).filter(Boolean);
  let best: string | null = null;
  let bestScore = 0;
  for (const sentence of sentences) {
    if (measures.length) {
      const available = new Set(extractClaimAnchors(sentence).map(measureKey));
      if (measures.some((value) => !available.has(value))) continue;
    }
    const text = sentence.toLowerCase();
    const hits = terms.filter((term) => containsSearchTerm(text, term));
    const matches = hits.length >= 2 || hits.some((term) => term.length >= 4) ||
      (measures.length > 0 && hits.length > 0);
    if (!matches) continue;
    const score = 1 + hits.reduce((sum, term) => sum + term.length, 0);
    if (score > bestScore) {
      best = sentence.trim();
      bestScore = score;
    }
  }
  return best;
}

export function isClaimGroundedInCitation(claim: string, citation: Citation): boolean {
  return locateCitationPassage(claim, citation) !== null;
}

/** 截取标记所在短句，供与文献摘录对照 */
export function extractClaimAroundMarker(
  fullText: string,
  markerIndex: number,
  markerLen: number
): string {
  if (!fullText || markerIndex < 0) return '';
  let before = fullText.slice(0, markerIndex);
  // 常见写法为「结论。[参考文献 1]」，标记属于前句，不能错拿后一句核对。
  const afterSentence = /[。；！？][ \t]*(?:\[参考文献\s*[^\]]+\][ \t]*)*$/.exec(before);
  if (afterSentence) before = before.slice(0, afterSentence.index);
  const after = fullText.slice(markerIndex + markerLen);
  const boundaryBefore = Math.max(
    before.lastIndexOf('。'),
    before.lastIndexOf('；'),
    before.lastIndexOf('\n'),
    before.lastIndexOf('！'),
    before.lastIndexOf('？')
  );
  const start = boundaryBefore + 1;
  const afterBoundary = after.search(/[。；\n！？]/);
  const end =
    afterBoundary >= 0
      ? markerIndex + markerLen + afterBoundary
      : fullText.length;
  return (afterSentence ? before.slice(start) : fullText.slice(start, end))
    .replace(/\[(?:参考文献\s*[^\]]+|来源\s*[:：][^\]]+)\]/g, '')
    .replace(/⟪|⟫/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 去掉「正文主张在对应文献标题/摘要中找不到支撑」的 [参考文献 k]。
 * 保留仍能对上的编号，无法找到依据时在对应位置标出未核实。
 */
export function groundCitationMarkers(content: string, citations: Citation[]): string {
  if (!content) return content;
  const unsupported = `[来源: ${UNGROUNDED_SOURCE_LABEL}]`;

  return content.replace(/\[参考文献\s*([^\]]*)\]/g, (full, inner: string, offset: number) => {
    const nums = parseRefIndices(inner).filter((n) => n <= citations.length);
    if (nums.length === 0) return unsupported;

    const claim = extractClaimAroundMarker(content, offset, full.length);
    const kept = nums.filter((n) =>
      isClaimGroundedInCitation(claim, citations[n - 1])
    );
    if (kept.length === 0) return unsupported;
    return `[参考文献 ${kept.sort((a, b) => a - b).join(',')}]`;
  });
}
