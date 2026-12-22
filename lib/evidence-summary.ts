import type { EvidenceCheck } from './types';

export function displayEvidenceStatus(check: EvidenceCheck): EvidenceCheck['status'] {
  if (check.status === 'direct' && (check.visual !== 'matched' || check.basis !== 'pdf' || !check.quote?.trim() ||
    !Number.isSafeInteger(check.page) || (check.page ?? 0) < 1)) return 'unknown';
  return check.status;
}

/** 只忽略 Markdown 排版和显示层替换的范围符。保留数值、单位、否定和条件。 */
export function visibleClaim(text: string) {
  return text.replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/, '')
    .replace(/[⟪⟫*\x60]/g, '').replace(/\s*[~～]\s*/g, '～').replace(/\s+/g, ' ').trim();
}

// 仅用于安排人工阅读顺序，不改变任何一条证据的核对结果。
const attentionRules = [
  ['用药剂量', /\d\s*(?:[μµunm]?g\b|mcg|ml\b|IU\b|U\b|毫克|微克|克|单位|毫升|万单位)|(?:静注|静推|泵注|给药|输注).{0,12}\d|\d\s*%\s*[^，。；]{0,9}(?:注射|静滴|静注)/i],
  ['时间窗', /\d\s*(?:小时|分钟|天|周|日|个月|秒|h(?:rs?)?\b|min\b|days?\b|weeks?\b)|(?:停药|停用|恢复用药|拔管|穿刺|置管|重启).{0,8}(?:前|后|间隔|时机)/i],
  ['分级与阈值', /(?:[≤≥＜＞<>]|不低于|不超过|小于|大于|至少|低于|高于)\s*\d|\d\s*(?:%|mmHg|mmol|g\/L|mEq)|(?:ASA|GOLD|NYHA|CHA₂?DS₂?|HAS-BLED|INR|分级|评分|阈值).{0,18}(?:\d|[Ⅰ-Ⅳ]|\b[IVX]+\b)/i],
  ['适用条件', /禁忌|禁止|禁用|不应|不得|严禁|仅限|必须|绝对|不推荐|不可|方可|适应证|可直接手术|暂缓手术|延期手术|桥接|(?:先于|之后|之前|先行).{0,18}(?:用药|给予|给药|阻滞|加用)/],
] as const;

export function evidencePriority(c: EvidenceCheck) {
  const status = displayEvidenceStatus(c);
  if (status === 'conflict') return '引文冲突';
  if (status === 'direct') return;
  const claim = visibleClaim(c.claim);
  return attentionRules.find(([, pattern]) => pattern.test(claim))?.[0];
}

export function summarizeEvidence(checks: EvidenceCheck[]) {
  const groups = new Map<string, EvidenceCheck[]>();
  const priorities = new Set<string>();
  let conflicts = 0;
  for (const [i, check] of checks.entries()) {
    // 一句多引和重复出现的同一句只列一次。每篇文献的判定与原句都保留。
    const key = visibleClaim(check.claim) || '#unlocated-' + i;
    const group = groups.get(key) || [];
    if (!group.some(c => c.ref === check.ref && c.status === check.status && c.basis === check.basis &&
      c.visual === check.visual && c.quote === check.quote && c.page === check.page &&
      c.section === check.section && c.reason === check.reason)) group.push(check);
    groups.set(key, group);
    const topic = evidencePriority(check);
    if (topic) priorities.add(topic);
  }
  const rank = (c: EvidenceCheck) => {
    const status = displayEvidenceStatus(c);
    if (status === 'conflict') return 0;
    if (evidencePriority(c)) return 1;
    return { unknown: 2, partial: 3, excerpt: 4, direct: 5 }[status];
  };
  const entries = Array.from(groups.values(), group => {
    group.sort((a, b) => rank(a) - rank(b));
    if (group[0].status === 'conflict') conflicts++;
    return { claim: visibleClaim(group[0].claim), items: group, rank: rank(group[0]) };
  }).sort((a, b) => a.rank - b.rank);
  const topics = ['引文冲突', ...attentionRules.map(([name]) => name)].filter(x => priorities.has(x));
  const hasPending = checks.some(c => ['unknown', 'partial'].includes(displayEvidenceStatus(c)));
  const summary = topics.length ? '请优先核对' + topics.join('、')
    : hasPending ? '部分表述尚待核实，可展开查看原因'
    : checks.some(c => displayEvidenceStatus(c) === 'excerpt') ? '部分依据来自摘要或摘录'
    : checks.length ? '已完成自动核对' : '';
  return { entries, summary, conflicts, topics };
}
