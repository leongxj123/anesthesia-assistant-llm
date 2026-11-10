import { marked } from 'marked';
import { normalizeMarkdownEmphasis } from './markdown-normalize';

marked.setOptions({
  gfm: true,
  breaks: false,
});

/** 将 Markdown 转为可嵌入打印页的 HTML（同步） */
export function markdownToHtml(md: string): string {
  const normalized = normalizeMarkdownEmphasis(md || '');
  const html = marked.parse(normalized, { async: false });
  return typeof html === 'string' ? html : String(html);
}
