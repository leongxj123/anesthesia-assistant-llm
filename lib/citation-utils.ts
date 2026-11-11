import type { Citation } from './types';

/** 将引用列表格式化为注入 Prompt 的编号块（1..n） */
export function formatNumberedCitations(citations: Citation[]): string {
  return citations
    .map((c, i) => {
      const srcTag =
        c.source === 'pubmed'
          ? '[PubMed]'
          : c.source === 'deepseek'
            ? '[DeepSeek联网]'
            : c.source === 'metaso'
              ? c.metasoScope === 'document'
                ? '[秘塔文库]'
                : c.metasoScope === 'image'
                  ? '[秘塔图片]'
                  : c.metasoScope === 'video'
                    ? '[秘塔视频]'
                    : '[秘塔学术]'
              : '';
      const title = (c.title || '').trim();
      const snip = (c.snippet || '').trim();
      // 标题也是可核对依据的一部分（DeepSeek 常把句子片段放进 title）
      const verify = (snip && snip !== title ? `${title}\n${snip}` : title || snip).slice(0, 480);
      const extra = verify
        ? `\n可核对摘录（标题+摘要均可作为挂靠依据）: ${verify}`
        : '\n可核对摘录: （无标题无摘要——本条禁止引用）';
      return `[${i + 1}] ${srcTag} ${title}${c.journal ? ' · ' + c.journal : ''} - ${c.link || ''}${extra}`;
    })
    .join('\n');
}

/**
 * 校正正文中的 [参考文献 x,y]：去掉越界编号；无有效编号则删除标记。
 * maxIndex=0 时清除全部参考文献标记。
 */
export function sanitizeCitationMarkers(content: string, maxIndex: number): string {
  if (!content) return content;

  const stripAll = maxIndex <= 0;

  return content.replace(/\[参考文献\s*([^\]]*)\]/g, (_full, inner: string) => {
    if (stripAll) return '';
    const nums = String(inner)
      .split(/[,，、\s]+/)
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n >= 1 && n <= maxIndex);
    const unique = [...new Set(nums)];
    if (unique.length === 0) return '';
    return `[参考文献 ${unique.join(',')}]`;
  });
}

/** 无核对依据时的诚实标签（禁止再用「专家经验」伪装权威） */
export const UNGROUNDED_SOURCE_LABEL = '证据不足/未核实';

/** 允许保留的软标签（非具体指南名/年份） */
const SOFT_SOURCE_RE =
  /^(证据不足\/未核实|证据不足|未核实|缺乏可核对依据|缺乏高质量循证证据|专家经验|临床共识\/专家经验|临床共识|临床实践|专家共识\/经验|Skill\/内置知识(?:（未核对最新版）)?|Skill内置知识|内置知识|药品说明书|本院实验室参考范围)$/u;

const LEGACY_UNGROUNDED_RE =
  /^(专家经验|临床共识\/专家经验|临床共识|临床实践|专家共识\/经验|证据不足|未核实|缺乏可核对依据|缺乏高质量循证证据)$/u;

/** 看起来像具体指南/共识名（含年份或「指南/共识/Guideline」） */
function looksLikeNamedGuideline(label: string): boolean {
  const t = label.trim();
  if (!t) return false;
  if (SOFT_SOURCE_RE.test(t)) return false;
  if (/\b(19|20)\d{2}\b/.test(t)) return true;
  if (/指南|共识|Guideline|guideline|Statement|Recommendations/i.test(t)) return true;
  return false;
}

/**
 * 校正 [来源: …]：
 * - 空/占位 / 旧「专家经验」类 → 证据不足/未核实（诚实降级，不伪装权威）
 * - 无编号文献时：具名指南/年份降级为 Skill/内置知识（未核对最新版），避免假权威
 * - 有编号文献时：软标签与具名来源均保留（编号文献另由 sanitizeCitationMarkers 约束）
 */
export function sanitizeSourceMarkers(content: string, hasNumberedCitations: boolean): string {
  if (!content) return content;

  return content.replace(/\[\s*来源\s*[:：]\s*([^\]]*)\s*\]/g, (_full, inner: string) => {
    const label = String(inner).trim().replace(/\s+/g, ' ');
    if (!label || /^[.。…xX?？\-—_]+$/.test(label) || /^(未知|不详|xxx|TODO|待查)$/i.test(label)) {
      return `[来源: ${UNGROUNDED_SOURCE_LABEL}]`;
    }
    if (LEGACY_UNGROUNDED_RE.test(label)) {
      return `[来源: ${UNGROUNDED_SOURCE_LABEL}]`;
    }
    if (SOFT_SOURCE_RE.test(label)) {
      return `[来源: ${label}]`;
    }
    if (!hasNumberedCitations && looksLikeNamedGuideline(label)) {
      return '[来源: Skill/内置知识（未核对最新版）]';
    }
    return `[来源: ${label}]`;
  });
}

/** 流结束后统一清洗编号引用 + 来源标签 */
export function sanitizeEvidenceMarkers(content: string, maxCitationIndex: number): string {
  const withCites = sanitizeCitationMarkers(content, maxCitationIndex);
  return sanitizeSourceMarkers(withCites, maxCitationIndex > 0);
}

/** 正文中实际出现的 [参考文献 n] 编号（1-based，已去重排序） */
export function extractCitedRefIndices(content: string): number[] {
  if (!content) return [];
  const found = new Set<number>();
  const re = /\[参考文献\s*([^\]]*)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    for (const part of String(m[1]).split(/[,，、\s]+/)) {
      const n = parseInt(part.trim(), 10);
      if (Number.isFinite(n) && n >= 1) found.add(n);
    }
  }
  return [...found].sort((a, b) => a - b);
}

/**
 * 附录只保留正文真正引用的文献，并重编号为连续 1..k（正文标记同步改写）。
 * 在「生成结束 onDone」就做，避免定稿长期停在 [2][3][9] 这种空洞编号。
 */
export function pruneCitationsToReferenced(
  content: string,
  citations: Citation[]
): { content: string; citations: Citation[]; refNumbers: number[] } {
  if (!citations.length) {
    return { content: sanitizeCitationMarkers(content, 0), citations: [], refNumbers: [] };
  }

  const used = extractCitedRefIndices(content).filter((n) => n <= citations.length);
  if (used.length === 0) {
    return { content: sanitizeCitationMarkers(content, 0), citations: [], refNumbers: [] };
  }

  const alreadyDense =
    used.length === citations.length && used.every((n, i) => n === i + 1);
  if (alreadyDense) {
    return { content, citations, refNumbers: used };
  }

  const oldToNew = new Map<number, number>();
  used.forEach((old, i) => oldToNew.set(old, i + 1));
  const pruned = used.map((old) => citations[old - 1]);
  const refNumbers = pruned.map((_, i) => i + 1);

  const remapped = content.replace(/\[参考文献\s*([^\]]*)\]/g, (_full, inner: string) => {
    const nums = String(inner)
      .split(/[,，、\s]+/)
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && oldToNew.has(n));
    const next = [...new Set(nums.map((n) => oldToNew.get(n)!))].sort((a, b) => a - b);
    if (next.length === 0) return '';
    return `[参考文献 ${next.join(',')}]`;
  });

  return { content: remapped, citations: pruned, refNumbers };
}

/**
 * 为点开预览保留稳定下标：截到正文用到的最大编号（citations[n-1] 仍对应 [参考文献 n]）。
 * 未引用的中间项仍留在数组里，附录展示请再用 pruneCitationsToReferenced / extractCitedRefIndices。
 */
export function trimCitationPoolToMaxReferenced(
  content: string,
  pool: Citation[]
): Citation[] {
  if (!pool.length) return [];
  const used = extractCitedRefIndices(content).filter((n) => n <= pool.length);
  if (used.length === 0) return [];
  return pool.slice(0, Math.max(...used));
}

function simplifyLatexFragment(inner: string): string {
  return inner
    .replace(/\\mathrm\{([^}]*)\}/g, '$1')
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\mathbf\{([^}]*)\}/g, '$1')
    .replace(/\\geq\b/g, '≥')
    .replace(/\\leq\b/g, '≤')
    .replace(/\\approx\b/g, '≈')
    .replace(/\\sim\b/g, '~')
    .replace(/\\times\b/g, '×')
    .replace(/\\cdot\b/g, '·')
    .replace(/\\%/g, '%')
    .replace(/\\,/g, ' ')
    .replace(/\\;/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/\\/g, '');
}

/**
 * 预览用：把抓取摘要里的裸 Markdown / LaTeX 整理成可读 Markdown
 * （不改变存库字段，仅影响展示）
 */
export function formatCitationSnippetForDisplay(raw: string): string {
  if (!raw?.trim()) return '';
  let s = raw
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner: string) => simplifyLatexFragment(inner))
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner: string) => simplifyLatexFragment(inner));
  s = simplifyLatexFragment(s);
  // 标题符号粘在行中时补空行，便于 Markdown 解析
  s = s.replace(/([^\n])\s*(#{1,4}\s+)/g, '$1\n\n$2');
  // 管道表若挤成一行，尽量在行首 | 前断行
  s = s.replace(/([^\n|])(\|(?:[^|\n]+\|){2,})/g, '$1\n$2');
  s = s.replace(/\n(\|[-:| ]+\|)\s*(?=\|)/g, '\n$1\n');
  return s.replace(/\u00a0/g, ' ').trim();
}

/** 抓取标题常为半截句子时，回退到期刊名或占位 */
export function displayCitationTitle(c: Citation): string {
  const title = (c.title || '').trim();
  const journal = (c.journal || '').trim();
  if (!title) return journal || '（无标题）';
  const looksFragment =
    /^[（(，,、]/.test(title) ||
    /[，,、]\s*$/.test(title) ||
    (title.length < 28 && /mg|次\/|每天/.test(title) && !/《|指南|共识|麻醉|嗜铬/.test(title));
  if (looksFragment) {
    if (journal) return journal;
    return '网页摘录（标题不完整）';
  }
  return title;
}
