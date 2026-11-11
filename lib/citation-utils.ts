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
              ? '[秘塔学术]'
              : '';
      const extra = c.snippet ? `\n摘要: ${c.snippet.slice(0, 280)}` : '';
      return `[${i + 1}] ${srcTag} ${c.title}${c.journal ? ' · ' + c.journal : ''} - ${c.link || ''}${extra}`;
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

/** 允许保留的软标签（非具体指南名/年份） */
const SOFT_SOURCE_RE =
  /^(专家经验|临床共识\/专家经验|临床共识|临床实践|专家共识\/经验|Skill\/内置知识(?:（未核对最新版）)?|Skill内置知识|内置知识|药品说明书|本院实验室参考范围|证据不足|缺乏高质量循证证据)$/u;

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
 * - 空/占位 → 专家经验
 * - 无编号文献时：具名指南/年份降级为 Skill/内置知识（未核对最新版），避免假权威
 * - 有编号文献时：软标签与具名来源均保留（编号文献另由 sanitizeCitationMarkers 约束）
 */
export function sanitizeSourceMarkers(content: string, hasNumberedCitations: boolean): string {
  if (!content) return content;

  return content.replace(/\[\s*来源\s*[:：]\s*([^\]]*)\s*\]/g, (_full, inner: string) => {
    const label = String(inner).trim().replace(/\s+/g, ' ');
    if (!label || /^[.。…xX?？\-—_]+$/.test(label) || /^(未知|不详|xxx|TODO|待查)$/i.test(label)) {
      return '[来源: 专家经验]';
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
