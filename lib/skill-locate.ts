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
    '中',
    '后',
    '前',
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
    '例如',
    '包括',
    '根据',
    '依据',
    '结论',
    '要点',
    '患者',
    '建议',
    '以下',
    '以上',
    '进行',
    '相关',
    '具体',
    '一般',
    '常规',
    '情况',
    '内容',
    '来源',
    'skill',
    '内置',
    '知识',
    '未核',
    '最新',
    '专家',
    '经验',
    '证据',
    '不足',
  ].map((s) => s.toLowerCase())
);

/** 抽取检索用词：中文滑窗 2～6 字、英文词、数字单位片段 */
export function extractLocateTerms(text: string): string[] {
  if (!text?.trim()) return [];
  const terms: string[] = [];

  // 连续汉字串上做滑窗，避免「嗜铬细胞瘤术前」整块匹配失败
  const cnSeqs = text.match(/[\u4e00-\u9fa5]+/g) || [];
  for (const seq of cnSeqs) {
    if (seq.length >= 2 && seq.length <= 14 && !STOP.has(seq)) terms.push(seq);
    for (let n = Math.min(6, seq.length); n >= 2; n--) {
      for (let i = 0; i + n <= seq.length; i++) {
        const t = seq.slice(i, i + n);
        if (!STOP.has(t)) terms.push(t);
      }
    }
  }

  const en = text.match(/[A-Za-z][A-Za-z0-9\-]{1,}/g) || [];
  for (const t of en) {
    const low = t.toLowerCase();
    if (!STOP.has(low) && low.length >= 2) terms.push(low);
  }
  const nums = text.match(/\d+\s*(?:mg|μg|ug|ml|mL|mmHg|%|天|周|小时|h|次)?/gi) || [];
  terms.push(...nums.map((n) => n.replace(/\s+/g, '').toLowerCase()));

  // 长词优先保留，限制数量
  const uniq = [...new Set(terms)].sort((a, b) => b.length - a.length);
  return uniq.slice(0, 80);
}

export interface SkillPassage {
  heading: string;
  text: string;
  score: number;
  hitTerms: string[];
  startLine: number;
}

function nearestHeading(lines: string[], lineIdx: number): string {
  for (let i = lineIdx; i >= 0; i--) {
    const L = lines[i].trim();
    if (/^#{1,4}\s+/.test(L)) return L.replace(/^#{1,4}\s+/, '');
    if (/^\*\*[^*].+\*\*$/.test(L)) return L.replace(/^\*\*|\*\*$/g, '');
  }
  return '（相关片段）';
}

function splitSkillBlocks(skillFull: string): { start: number; text: string }[] {
  const lines = skillFull.split('\n');
  const blocks: { start: number; text: string }[] = [];
  let buf: string[] = [];
  let start = 0;

  const flush = (endExclusive: number) => {
    const text = buf.join('\n').trim();
    if (text.length >= 12) blocks.push({ start, text });
    buf = [];
    start = endExclusive;
  };

  for (let i = 0; i < lines.length; i++) {
    const L = lines[i];
    const trimmed = L.trim();
    const isHeading = /^#{1,4}\s+/.test(trimmed) || /^\*\*[^*].+\*\*$/.test(trimmed);
    if (isHeading && buf.length > 0) {
      flush(i);
    }
    if (buf.length === 0) start = i;
    buf.push(L);
    // 空行切段（避免块过大）
    if (!trimmed && buf.length > 4) {
      flush(i + 1);
    }
  }
  if (buf.length) flush(lines.length);
  return blocks;
}

/**
 * 按会诊正文上下文，在 Skill 全文中定位最相关段落
 */
export function locateSkillPassages(
  skillFull: string,
  contextHint: string,
  maxPassages: number = 4
): SkillPassage[] {
  const terms = extractLocateTerms(contextHint);
  if (terms.length === 0 || !skillFull.trim()) return [];

  const lines = skillFull.split('\n');
  const blocks = splitSkillBlocks(skillFull);
  const scored: SkillPassage[] = [];

  for (const b of blocks) {
    const low = b.text.toLowerCase();
    const hitTerms: string[] = [];
    let score = 0;
    for (const t of terms) {
      const tl = t.toLowerCase();
      if (!low.includes(tl)) continue;
      hitTerms.push(t);
      score += Math.min(3, Math.max(1, t.length / 2));
      const head = nearestHeading(lines, b.start).toLowerCase();
      if (head.includes(tl)) score += 2.5;
    }
    if (score < 1.5 || hitTerms.length === 0) continue;
    scored.push({
      heading: nearestHeading(lines, b.start),
      text: b.text,
      score,
      hitTerms: [...new Set(hitTerms)].slice(0, 12),
      startLine: b.start,
    });
  }

  scored.sort((a, b) => b.score - a.score || a.startLine - b.startLine);
  const out: SkillPassage[] = [];
  for (const p of scored) {
    if (out.some((o) => o.text.includes(p.text) || p.text.includes(o.text))) continue;
    out.push(p);
    if (out.length >= maxPassages) break;
  }
  return out;
}

/** 把命中词包成 ⟦…⟧，UI 再渲染成高亮 */
export function wrapHitsForDisplay(text: string, hitTerms: string[]): string {
  if (!text || hitTerms.length === 0) return text;
  const sorted = [...hitTerms].sort((a, b) => b.length - a.length);
  let out = text;
  for (const term of sorted) {
    if (!term) continue;
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(${escaped})`, 'gi'), '⟦$1⟧');
  }
  return out;
}

/** 渲染带 ⟦hit⟧ 的纯文本为 React 可拆片段的数据结构 */
export function splitHighlightedText(text: string): Array<{ text: string; hit: boolean }> {
  const parts: Array<{ text: string; hit: boolean }> = [];
  const re = /⟦([^⟧]+)⟧/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index), hit: false });
    parts.push({ text: m[1], hit: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), hit: false });
  return parts.length ? parts : [{ text, hit: false }];
}
