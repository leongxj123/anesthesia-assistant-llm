import type { Citation } from './types';
import { extractQueryTerms } from './relevance-filter';

/** 从主张中抽取「可核对锚点」：具体数字/百分数/血压等 */
export function extractClaimAnchors(claim: string): string[] {
  if (!claim) return [];
  const raw =
    claim.match(
      /\d+(?:\.\d+)?(?:\s*(?:%|％)?\s*[~\-～—至到]\s*\d+(?:\.\d+)?)?\s*(?:%|％|mmHg|mg|μg|ug|ml|mL|天|周|h|小时|次\/日|次)?/gi
    ) || [];
  return [
    ...new Set(
      raw.map((n) =>
        n
          .replace(/\s+/g, '')
          .replace(/[～—至到]/g, '~')
          .replace(/％/g, '%')
          .toLowerCase()
      )
    ),
  ].filter((a) => a.length >= 1);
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

function normalizeBlob(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[～—至到]/g, '~')
    .replace(/％/g, '%');
}

function citationBlob(c: Citation): string {
  return normalizeBlob(`${c.title || ''} ${c.snippet || ''} ${c.journal || ''}`);
}

function anchorInBlob(anchor: string, blob: string): boolean {
  const a = normalizeBlob(anchor);
  if (!a) return false;
  if (blob.includes(a)) return true;
  // 24%~50% ↔ 24-50% / 24%to50%
  const asHyphen = a.replace(/~/g, '-');
  if (blob.includes(asHyphen)) return true;
  const parts = a.split(/[~-]/).map((p) => p.trim()).filter((p) => p.length >= 1);
  if (parts.length >= 2 && parts.every((p) => blob.includes(p))) return true;
  return false;
}

/**
 * 主张是否能被该条文献的「标题+摘要」支撑（用户应能在预览摘录里对上）。
 * - 有具体数字/百分数：至少命中一个锚点，否则判定无据
 * - 另需主题词重叠（避免数字巧合）
 */
export function isClaimGroundedInCitation(claim: string, citation: Citation): boolean {
  const blob = citationBlob(citation);
  // 短中文题名也允许进入核对（原先 <12 会误杀「嗜铬细胞瘤术前准备」一类标题）
  if (blob.length < 6) return false;

  const anchors = extractClaimAnchors(claim);
  let anchorHits = 0;
  for (const a of anchors) {
    if (anchorInBlob(a, blob)) anchorHits += 1;
  }

  // 中文主张 ↔ 英文摘录：用病种映射扩成双语词再打分（否则嗜铬正文挂不上 pheochromocytoma 文献）
  const terms = [
    ...extractClaimTerms(claim).filter((t) => t.length >= 2),
    ...extractQueryTerms(claim).filter((t) => t.length >= 2),
  ];
  const uniqTerms = [...new Set(terms.map((t) => t.toLowerCase()))];
  let termHits = 0;
  for (const t of uniqTerms) {
    if (blob.includes(t)) termHits += 1;
  }
  const hasStrongTopic =
    termHits >= 2 || uniqTerms.some((t) => t.length >= 4 && blob.includes(t));

  // 两个以上关键数字都能在摘录里找到 → 足够让用户核对
  if (anchorHits >= 2) return true;
  if (anchorHits >= 1 && (termHits >= 1 || uniqTerms.length === 0)) return true;

  if (anchors.length === 0) {
    if (hasStrongTopic) return true;
    if (termHits >= 2) return true;
    if (uniqTerms.some((t) => t.length >= 4 && blob.includes(t))) return true;
    return false;
  }

  // 有数字但摘录全不对上：
  // - 含「24%~50%」这类区间流行病学数字 → 必须拒绝（不能只因病种相同就挂假数字）
  // - 病例点值（年龄、单次化验）+ 主题明显命中 → 允许保留
  if (anchorHits === 0) {
    if (anchors.some((a) => /~/.test(a))) return false;
    return hasStrongTopic;
  }
  return false;
}

/** 截取标记所在短句，供与文献摘录对照 */
export function extractClaimAroundMarker(
  fullText: string,
  markerIndex: number,
  markerLen: number
): string {
  if (!fullText || markerIndex < 0) return '';
  const before = fullText.slice(0, markerIndex);
  const after = fullText.slice(markerIndex + markerLen);
  const boundaryBefore = Math.max(
    before.lastIndexOf('。'),
    before.lastIndexOf('；'),
    before.lastIndexOf('\n'),
    before.lastIndexOf('！'),
    before.lastIndexOf('？')
  );
  const start = boundaryBefore >= 0 ? boundaryBefore + 1 : Math.max(0, markerIndex - 100);
  const afterBoundary = after.search(/[。；\n！？]/);
  const end =
    afterBoundary >= 0
      ? markerIndex + markerLen + afterBoundary
      : Math.min(fullText.length, markerIndex + markerLen + 80);
  return fullText
    .slice(start, end)
    .replace(/\[(?:参考文献\s*[^\]]+|来源\s*[:：][^\]]+)\]/g, '')
    .replace(/⟪|⟫/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 去掉「正文主张在对应文献标题/摘要中找不到支撑」的 [参考文献 k]。
 * 保留仍能对上的编号；一个标记下全部对不上则删除该标记。
 */
export function groundCitationMarkers(content: string, citations: Citation[]): string {
  if (!content || citations.length === 0) return content;

  return content.replace(/\[参考文献\s*([^\]]*)\]/g, (full, inner: string, offset: number) => {
    const nums = String(inner)
      .split(/[,，、\s]+/)
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n >= 1 && n <= citations.length);
    if (nums.length === 0) return '';

    const claim = extractClaimAroundMarker(content, offset, full.length);
    const kept = [...new Set(nums)].filter((n) =>
      isClaimGroundedInCitation(claim, citations[n - 1])
    );
    if (kept.length === 0) return '';
    return `[参考文献 ${kept.sort((a, b) => a - b).join(',')}]`;
  });
}
