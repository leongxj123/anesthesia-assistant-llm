import type { ChatMessage, ChatMode, Citation } from './types';
import { pruneCitationsToReferenced } from './citation-utils';
import { markdownToHtml } from './markdown-to-html';

/** 导出/打印前：附录只留正文引用，并与正文同步收成连续 1..k */
function alignedCitations(
  content: string,
  citations?: Citation[]
): { content: string; citations?: Citation[]; refNumbers?: number[] } {
  if (!citations?.length) return { content, citations };
  const pruned = pruneCitationsToReferenced(content, citations);
  return {
    content: pruned.content,
    citations: pruned.citations.length > 0 ? pruned.citations : undefined,
    refNumbers: pruned.refNumbers.length > 0 ? pruned.refNumbers : undefined,
  };
}

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString('zh-CN', { hour12: false });
  } catch {
    return String(ts);
  }
}

function formatCitationsMarkdown(citations?: Citation[], refNumbers?: number[]): string {
  if (!citations?.length) return '';
  const lines = citations.map((c, i) => {
    const n = refNumbers?.[i] ?? i + 1;
    const src =
      c.source === 'pubmed'
        ? 'PubMed'
        : c.source === 'deepseek'
          ? 'DeepSeek联网'
          : c.source === 'metaso'
            ? c.metasoScope === 'document'
              ? '秘塔文库'
              : c.metasoScope === 'image'
                ? '秘塔图片'
                : c.metasoScope === 'video'
                  ? '秘塔视频'
                  : '秘塔学术'
            : '其他';
    const meta = [c.journal, c.date, c.pmid ? `PMID:${c.pmid}` : ''].filter(Boolean).join(' · ');
    const title = c.link ? `[${c.title}](${c.link})` : c.title;
    return `${n}. **[${src}]** ${title}${meta ? `（${meta}）` : ''}`;
  });
  return `\n\n**参考文献**\n\n${lines.join('\n')}`;
}

function sourceBadge(c: Pick<Citation, 'source' | 'metasoScope'>): string {
  if (c.source === 'pubmed') {
    return '<span class="badge badge-pubmed">PubMed</span>';
  }
  if (c.source === 'metaso') {
    const label =
      c.metasoScope === 'document'
        ? '秘塔文库'
        : c.metasoScope === 'image'
          ? '秘塔图片'
          : c.metasoScope === 'video'
            ? '秘塔视频'
            : '秘塔学术';
    return `<span class="badge badge-metaso">${label}</span>`;
  }
  if (c.source === 'deepseek') {
    return '<span class="badge badge-deepseek">DeepSeek联网</span>';
  }
  return '';
}

function citationsToHtml(citations?: Citation[], refNumbers?: number[]): string {
  if (!citations?.length) return '';
  const items = citations
    .map((c, i) => {
      const n = refNumbers?.[i] ?? i + 1;
      const meta = [c.authors?.slice(0, 3).join(', '), c.journal, c.date, c.pmid ? `PMID:${c.pmid}` : '']
        .filter(Boolean)
        .join(' · ');
      const title = c.link
        ? `<a href="${escapeHtml(c.link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.title)}</a>`
        : escapeHtml(c.title);
      return `<li value="${n}"><span class="cite-num">[${n}]</span> ${sourceBadge(c)}${title}${meta ? `<div class="cite-meta">${escapeHtml(meta)}</div>` : ''}</li>`;
    })
    .join('');
  return `<div class="citations"><h3>参考文献</h3><ol>${items}</ol></div>`;
}

/** 将当前对话导出为 Markdown 全文 */
export function buildConversationMarkdown(options: {
  title: string;
  mode: ChatMode;
  messages: ChatMessage[];
}): string {
  const { title, mode, messages } = options;
  const modeLabel = mode === 'consultation' ? '会诊模式' : '问答模式';
  const header = [
    `# ${title || '麻醉科会诊助手对话'}`,
    '',
    `- 模式：${modeLabel}`,
    `- 导出时间：${formatTime(Date.now())}`,
    `- 消息数：${messages.length}`,
    '',
    '> 本导出由麻醉科会诊助手生成，仅供临床参考，不构成诊疗建议。',
    '',
    '---',
    '',
  ].join('\n');

  const body = messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m, idx) => {
      const who = m.role === 'user' ? '用户' : '助手';
      const imgNote =
        m.images && m.images.length > 0
          ? `\n\n（本条含 ${m.images.length} 张图片附件；导出为文字记录，不含原图。）`
          : '';
      const reasoning =
        m.role === 'assistant' && m.reasoning?.trim()
          ? `\n\n<details><summary>思考过程</summary>\n\n${m.reasoning.trim()}\n\n</details>`
          : '';
      const aligned =
        m.role === 'assistant'
          ? alignedCitations(m.content.trim() || '（空）', m.citations)
          : { content: m.content.trim() || '（空）', citations: undefined };
      return [
        `## ${idx + 1}. ${who}`,
        '',
        `*${formatTime(m.timestamp)}*`,
        '',
        aligned.content,
        imgNote,
        reasoning,
        formatCitationsMarkdown(aligned.citations, aligned.refNumbers),
        '',
        '---',
        '',
      ].join('\n');
    })
    .join('\n');

  return header + body;
}

export function downloadTextFile(filename: string, content: string, mime = 'text/markdown;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const PRINT_STYLES = `
@page { margin: 14mm 12mm; }
* { box-sizing: border-box; }
body {
  font-family: "Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei",
    -apple-system, sans-serif;
  max-width: 860px;
  margin: 0 auto;
  padding: 24px 20px 40px;
  line-height: 1.75;
  color: #1e293b;
  font-size: 13.5px;
  background: #fff;
}
.doc-header { margin-bottom: 1.25rem; padding-bottom: 0.75rem; border-bottom: 2px solid #e2e8f0; }
.doc-header h1 { font-size: 1.35rem; margin: 0 0 0.5rem; color: #0f172a; line-height: 1.4; }
.meta { list-style: none; padding: 0; margin: 0; color: #64748b; font-size: 12px; }
.meta li { margin: 0.15rem 0; }
.disclaimer {
  margin: 0.75rem 0 0;
  padding: 0.5rem 0.75rem;
  border-left: 3px solid #94a3b8;
  background: #f8fafc;
  color: #64748b;
  font-size: 12px;
}
.turn { margin: 1.25rem 0; }
.turn-head {
  display: flex; align-items: baseline; justify-content: space-between; gap: 12px;
  margin-bottom: 0.5rem; padding-bottom: 0.35rem; border-bottom: 1px solid #e2e8f0;
  /* 仅标题行尽量不拆页；整段 turn 绝不可 avoid，否则长回复会整块挤到下一页留下大片空白 */
  break-inside: avoid;
  page-break-inside: avoid;
}
.turn-role { font-weight: 700; font-size: 0.95rem; color: #334155; }
.turn-role.user { color: #1d4ed8; }
.turn-role.assistant { color: #0f766e; }
.turn-time { font-size: 11px; color: #94a3b8; white-space: nowrap; }
.turn-body h1 { font-size: 1.2rem; border-bottom: 2px solid #e2e8f0; padding-bottom: 0.25em; }
.turn-body h2 { font-size: 1.05rem; }
.turn-body h3, .turn-body h4 { font-size: 0.98rem; }
.turn-body h1, .turn-body h2, .turn-body h3, .turn-body h4 {
  color: #334155; margin: 1em 0 0.4em; font-weight: 700;
  break-after: avoid;
  page-break-after: avoid;
}
.turn-body p { margin: 0.45em 0; orphans: 2; widows: 2; }
.turn-body ul, .turn-body ol { margin: 0.4em 0; padding-left: 1.4em; }
.turn-body li { margin: 0.2em 0; }
.turn-body strong { font-weight: 700; color: #0f172a; }
.turn-body blockquote {
  border-left: 3px solid #cbd5e1; padding-left: 0.75em; color: #64748b; margin: 0.5em 0;
}
.turn-body hr { border: none; border-top: 1px solid #e2e8f0; margin: 1em 0; }
.turn-body table { width: 100%; border-collapse: collapse; margin: 0.6em 0; font-size: 12.5px; }
.turn-body tr { break-inside: avoid; page-break-inside: avoid; }
.turn-body th, .turn-body td { border: 1px solid #e2e8f0; padding: 5px 8px; text-align: left; }
.turn-body th { background: #f1f5f9; font-weight: 600; }
.turn-body a { color: #2563eb; word-break: break-all; }
.turn-body code {
  font-family: ui-monospace, Consolas, monospace; font-size: 0.9em;
  background: #f1f5f9; padding: 0.1em 0.35em; border-radius: 3px;
}
.turn-body pre {
  background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px;
  padding: 0.75em; overflow-x: auto; font-size: 12px;
}
.turn-body pre code { background: none; padding: 0; }
.note { color: #64748b; font-size: 12px; margin: 0.5em 0; }
.reasoning {
  margin: 0.75em 0; padding: 0.5em 0.75em; background: #f8fafc;
  border: 1px solid #e2e8f0; border-radius: 6px; font-size: 12px; color: #64748b;
}
.reasoning summary { cursor: pointer; font-weight: 600; color: #475569; }
.citations { margin-top: 0.85em; }
.citations h3 { font-size: 0.95rem; margin: 0.5em 0; }
.citations ol { padding-left: 1.25em; margin: 0.25em 0; }
.citations li { margin: 0.35em 0; }
.cite-meta { font-size: 11px; color: #94a3b8; margin-top: 0.15em; }
.badge {
  display: inline-block; padding: 1px 6px; border-radius: 4px;
  font-size: 10px; font-weight: 600; margin-right: 6px; vertical-align: middle;
}
.badge-pubmed { background: #dbeafe; color: #1d4ed8; }
.badge-metaso { background: #f3e8ff; color: #7c3aed; }
.badge-deepseek { background: #d1fae5; color: #047857; }
.src-badge {
  display: inline-flex; align-items: center; vertical-align: middle;
  margin: 0 2px; padding: 1px 6px; border-radius: 4px; border: 1px solid transparent;
  font-size: 10px; font-weight: 600; line-height: 1.2; white-space: nowrap;
}
.src-badge-ref { background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; }
.src-badge-skill { background: #eef2ff; color: #4338ca; border-color: #c7d2fe; }
.src-badge-expert { background: #fffbeb; color: #92400e; border-color: #fde68a; }
.src-badge-guide { background: #f0fdfa; color: #0f766e; border-color: #99f6e4; }
.src-badge-other { background: #f1f5f9; color: #475569; border-color: #e2e8f0; }
.doc-footer {
  margin-top: 2rem; padding-top: 0.75rem; border-top: 1px solid #e2e8f0;
  text-align: center; color: #94a3b8; font-size: 11px;
}
@media print {
  body { margin: 0; padding: 0; max-width: none; }
  .turn, .turn-body, .citations, .reasoning {
    break-inside: auto;
    page-break-inside: auto;
  }
  a { color: #1e293b; text-decoration: none; }
  .doc-footer { break-inside: avoid; page-break-inside: avoid; }
}
`.trim();

/** 构建已渲染 Markdown 的完整对话打印 HTML */
export function buildConversationPrintHtml(options: {
  title: string;
  mode: ChatMode;
  messages: ChatMessage[];
}): string {
  const { title, mode, messages } = options;
  const modeLabel = mode === 'consultation' ? '会诊模式' : '问答模式';
  const safeTitle = escapeHtml(title || '麻醉科会诊助手对话');

  const turns = messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m, idx) => {
      const who = m.role === 'user' ? '用户' : '助手';
      const roleClass = m.role === 'user' ? 'user' : 'assistant';
      const aligned =
        m.role === 'assistant'
          ? alignedCitations(m.content.trim() || '（空）', m.citations)
          : { content: m.content.trim() || '（空）', citations: undefined };
      const bodyHtml = markdownToHtml(aligned.content);
      const imgNote =
        m.images && m.images.length > 0
          ? `<p class="note">（本条含 ${m.images.length} 张图片附件；导出为文字记录，不含原图。）</p>`
          : '';
      const reasoning =
        m.role === 'assistant' && m.reasoning?.trim()
          ? `<details class="reasoning"><summary>思考过程</summary><div>${markdownToHtml(m.reasoning.trim())}</div></details>`
          : '';
      return `<section class="turn">
  <div class="turn-head">
    <span class="turn-role ${roleClass}">${idx + 1}. ${who}</span>
    <span class="turn-time">${escapeHtml(formatTime(m.timestamp))}</span>
  </div>
  <div class="turn-body">${bodyHtml}</div>
  ${imgNote}
  ${reasoning}
  ${citationsToHtml(aligned.citations, aligned.refNumbers)}
</section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${safeTitle}</title>
<style>${PRINT_STYLES}</style>
</head>
<body>
<header class="doc-header">
  <h1>${safeTitle}</h1>
  <ul class="meta">
    <li>模式：${modeLabel}</li>
    <li>导出时间：${escapeHtml(formatTime(Date.now()))}</li>
    <li>消息数：${messages.filter((m) => m.role === 'user' || m.role === 'assistant').length}</li>
  </ul>
  <p class="disclaimer">本导出由麻醉科会诊助手生成，仅供临床参考，不构成诊疗建议。</p>
</header>
<main>
${turns}
</main>
<footer class="doc-footer">麻醉科会诊助手 · ${escapeHtml(formatTime(Date.now()))}</footer>
</body>
</html>`;
}

/** 打开可打印/另存 PDF 的完整对话页（Markdown 已渲染为 HTML） */
export function openConversationPrintView(options: {
  title: string;
  mode: ChatMode;
  messages: ChatMessage[];
}): void {
  const html = buildConversationPrintHtml(options);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank');
  if (win) {
    win.onload = () => {
      setTimeout(() => {
        win.focus();
        win.print();
        // 稍后再释放，避免打印对话框未就绪时文档被回收
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }, 250);
    };
  } else {
    URL.revokeObjectURL(url);
  }
}

/** 单条助手消息打印 HTML（会诊意见） */
export function buildMessagePrintHtml(options: {
  content: string;
  citations?: Citation[];
  title?: string;
}): string {
  const title = escapeHtml(options.title || '麻醉科会诊意见');
  const aligned = alignedCitations(options.content || '', options.citations);
  const body = markdownToHtml(aligned.content);
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<title>${title}</title>
<style>${PRINT_STYLES}</style>
</head>
<body>
<header class="doc-header"><h1>${title}</h1></header>
<main><div class="turn-body">${body}</div>${citationsToHtml(aligned.citations, aligned.refNumbers)}</main>
<footer class="doc-footer">由麻醉科会诊助手生成 · ${escapeHtml(new Date().toLocaleDateString('zh-CN'))}</footer>
</body>
</html>`;
}

export function openMessagePrintView(options: {
  content: string;
  citations?: Citation[];
  title?: string;
}): void {
  const html = buildMessagePrintHtml(options);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank');
  if (win) {
    win.onload = () => {
      setTimeout(() => {
        win.focus();
        win.print();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }, 250);
    };
  } else {
    URL.revokeObjectURL(url);
  }
}

export function defaultExportFilename(title: string): string {
  const safe = (title || '对话')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 60)
    .replace(/[_.]+$/g, '');
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `麻醉会诊_${safe || '对话'}_${stamp}.md`;
}
