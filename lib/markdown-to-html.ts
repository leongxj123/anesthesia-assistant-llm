import { marked } from 'marked';
import { normalizeMarkdownEmphasis } from './markdown-normalize';
import { decorateSourceMarkersHtml } from './source-markers';

marked.setOptions({
  gfm: true,
  breaks: false,
});

/** 将 Markdown 转为可嵌入打印页的 HTML（同步）；来源标记渲染为彩色徽标 */
export function markdownToHtml(md: string): string {
  const normalized = normalizeMarkdownEmphasis(md || '');
  const html = marked.parse(normalized, { async: false });
  const raw = typeof html === 'string' ? html : String(html);
  return decorateSourceMarkersHtml(raw);
}
