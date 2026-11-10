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
