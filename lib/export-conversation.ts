import { marked, Renderer } from 'marked';
import type { ChatMessage, ChatMode, Citation } from './types';
import { citationAuthors, citationDate, extractCitedRefIndices, pruneCitationsToReferenced, sanitizeCitationMarkers } from './citation-utils';
import { normalizeMarkdownEmphasis } from './markdown-normalize';
import { decorateSourceMarkersHtml, displayEvidenceStatus } from './source-markers';
import { draftReviewNotice, evidenceBasisLabels, evidenceLabels } from './evidence-labels';
import { summarizeEvidence } from './evidence-summary';
import { prepareFactCheckView } from './reply-fact-check';
import { retrievalNotices } from './source-report';
import { metasoScopeLabel } from './metaso-search';

type PrintableMessage = Pick<ChatMessage, 'content'> & Partial<ChatMessage> & { title?: string };
type CitationGroup = { label: string; items: Citation[]; offset: number; media?: boolean };

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString('zh-CN', { hour12: false });
}

function safeUrl(value: string): string {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function mdLiteral(value: string): string {
  return value.replace(/\s+/g, ' ').trim().replace(/([\\*_\x60[\]~|])/g, '\\$1')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\\\[(参考文献 [0-9,]+)\\\]/g, '[$1]');
}

function safeMarkdownContent(text: string): string {
  // 保留正文的表格、强调、列表和代码，单独处理原始标签、非网页链接和自动加载的图片。
  let content = text;
  marked.walkTokens(marked.lexer(text), (token) => {
    if (token.type === 'html') {
      content = content.replaceAll(token.raw, () => escapeHtml(token.raw));
    } else if (token.type === 'link' || token.type === 'image') {
      if (!safeUrl(token.href)) content = content.replaceAll(token.raw, () => mdLiteral(token.text));
      else if (token.type === 'image') content = content.replaceAll(token.raw, () => token.raw.slice(1));
    }
  });
  return content;
}

// 打印内容来自对话和外部文献。保留排版，原始 HTML 当作文字，图片仅提供链接。
function renderBody(text: string): string {
  const renderer = new Renderer();
  renderer.html = (token) => escapeHtml(token.text);
  renderer.link = function (token) {
    const url = safeUrl(token.href);
    const label = this.parser.parseInline(token.tokens);
    return url ? `<a href="${escapeHtml(url)}" rel="noopener noreferrer">${label}</a>` : label;
  };
  renderer.image = (token) => {
    const url = safeUrl(token.href);
    const label = escapeHtml(token.text || '图片');
    return url ? `<a href="${escapeHtml(url)}" rel="noopener noreferrer">${label}</a>` : label;
  };
  return decorateSourceMarkersHtml(marked.parse(normalizeMarkdownEmphasis(text), {
    renderer, gfm: true, async: false,
  }));
}

function sourceName(c: Citation): string {
  if (c.source === 'pubmed') return 'PubMed';
  if (c.source === 'metaso') return metasoScopeLabel(c.metasoScope);
  if (c.source === 'deepseek') return 'DeepSeek联网';
  return '其他';
}

function citationInfo(c: Citation) {
  const label = sourceName(c);
  const meta = [
    citationAuthors(c), c.journal !== label && c.journal, citationDate(c), c.publicationTypes?.join('、'),
    c.pmid && `PMID ${c.pmid}`, c.doi && `DOI ${c.doi}`,
  ].filter(Boolean).join(' · ');
  const excerpt = c.abstract?.trim()
    ? `摘要　${c.abstract.trim()}`
    : !c.excerptOmitted && c.snippet?.trim() && c.snippet.trim() !== c.title.trim()
      ? `检索摘录（可能存在识别错误）　${c.snippet.trim()}` : '';
  return { label, meta, excerpt, url: safeUrl(c.link) };
}

/** 正文仅保留实际引用。复核资料不做正文裁剪，编号接在正文之后，媒体另列。 */
function prepare(rawMessage: PrintableMessage) {
  const message = prepareFactCheckView(rawMessage);
  const assistant = !message.role || message.role === 'assistant';
  const clean = (text: string) => assistant ? text.replace(/[⟪⟫]/g, '') : text;
  const raw = clean(message.content).trim();
  const original = assistant ? message.citations ?? [] : [];
  const body = assistant
    ? pruneCitationsToReferenced(sanitizeCitationMarkers(raw, original.length), original)
    : { content: raw, citations: [] };
  const review = message.reviewCitations ?? [];
  const groups: CitationGroup[] = [
    { label: '参考文献', items: body.citations, offset: 0 },
    { label: '补检文献（仅供复核）', items: review, offset: body.citations.length },
    { label: '图片与视频（辅助资料）', items: message.mediaCitations ?? [], offset: 0, media: true },
  ];
  // 兼容旧记录中的稀疏编号，确保复核建议不会误指另一篇文献。
  const numbers = extractCitedRefIndices(raw).filter((n) => n <= original.length);
  review.forEach((_, i) => numbers.push(original.length + i + 1));
  const align = (value: string) => clean(value).replace(/\[参考文献\s*([^\]]*)\]/g, (ref) => {
    const ids = extractCitedRefIndices(ref).map((n) => numbers.indexOf(n) + 1).filter(Boolean);
    return ids.length ? `[参考文献 ${ids.join(',')}]` : '（原引用无法核实）';
  });

  const notices: string[] = [];
  if (assistant && message.factCheck?.issues?.length) {
    notices.push(draftReviewNotice(message.factCheck.issues.length));
  }
  if (message.generation) {
    const status = { streaming: '正在生成', interrupted: '生成中断', stopped: '已停止生成' };
    notices.push(`${status[message.generation]}，本条回复尚未完成。${message.generationError || ''}`);
  }
  if (message.retrievalFallbackReason) notices.push('检索提示　规划服务暂时不可用，本轮已按医学主题检索。');
  for (const warning of retrievalNotices(message.retrievalWarnings)) notices.push('检索提示　' + clean(warning));
  for (const notice of message.evidenceNotices ?? []) notices.push(clean(notice));
  const evidence = (message.evidenceChecks || []).flatMap((check) => {
    const number = numbers.indexOf(check.ref) + 1;
    const source = original[check.ref - 1];
    if (!number || !source) return [];
    const status = displayEvidenceStatus(check);
    const info = [evidenceBasisLabels[check.basis], check.basis === 'pdf' && check.page && '第 ' + check.page + ' 页',
      check.section]
      .filter(Boolean).join(' · ');
    const pdf = safeUrl(source.pdfUrl || source.link).split('#')[0];
    const url = check.basis === 'pdf' && check.quote && pdf && Number.isSafeInteger(check.page) && check.page! > 0
      ? pdf + '#page=' + check.page : '';
    return [{ title: '[参考文献 ' + number + '] ' + evidenceLabels[status] + ' · ' + info,
      claim: check.claim, reason: check.reason, quote: check.quote, url, status, check }];
  });
  if (body.citations.length && !evidence.length) notices.push('本条引用尚未逐项核对，编号仅标明来源。');
  const assessment = summarizeEvidence(evidence.map(e => e.check));
  if (assessment.summary && evidence.some(e => e.status !== 'direct')) {
    notices.push(`引用核对 · ${assessment.summary}。请对照原文确认后再采纳。`);
  }
  const checks: string[] = [];
  const fact = message.factCheck;
  if (fact) {
    const status = { ok: '正文复核未另列问题，引用仍需人工核对', revised: '事实复核发现待核对问题', incomplete: '事实复核未完成' };
    checks.push(status[fact.status]);
    if (fact.note) checks.push(align(fact.note));
    fact.issues.forEach((issue, i) => {
      if (issue.quote) checks.push(`问题 ${i + 1} 原句　${align(issue.quote)}`);
      else checks.push(`问题 ${i + 1} 未能唯一定位原句，请结合正文上下文核对。`);
      checks.push(`问题 ${i + 1} 待核对　${align(issue.what)}`);
      checks.push(`建议　${align(issue.action)}`);
    });
  }
  const attachments = message.images?.length
    ? `本条含 ${message.images.length} 张图片附件，文字记录不含原图。` : '';
  return {
    content: body.content || '（空）', notices, checks, attachments, evidence,
    groups: groups.filter((g) => g.items.length),
    reasoning: assistant ? clean(message.reasoning || '').trim() : '',
  };
}

function markdownGroup(group: CitationGroup) {
  const lines = group.items.map((citation, i) => {
    const { label, meta, excerpt, url } = citationInfo(citation);
    const name = mdLiteral(citation.pdfTitle || citation.title);
    const title = url ? `[${name}](${url.replace(/\(/g, '%28').replace(/\)/g, '%29')})` : name;
    const number = group.media ? '-' : `${group.offset + i + 1}.`;
    return `${number} **[${label}]** ${title}${meta ? `（${mdLiteral(meta)}）` : ''}` +
      (excerpt ? `  \n    ${mdLiteral(excerpt)}` : '');
  });
  return `**${group.label}**\n\n${lines.join('\n')}`;
}

function markdownMessage(message: ChatMessage, includeReasoning: boolean) {
  const view = prepare(message);
  const sections = [
    ...view.notices.map((text) => '> **' + mdLiteral(text) + '**'),
    safeMarkdownContent(view.content),
    view.attachments,
    includeReasoning && view.reasoning
      ? `<details><summary>思考过程</summary>\n\n${safeMarkdownContent(view.reasoning)}\n\n</details>` : '',
    view.checks.length ? `**事实复核**\n\n${view.checks.map((s) => '- ' + mdLiteral(s)).join('\n')}` : '',
    view.evidence.length ? '**引用核对（自动判读，需人工确认）**\n\n' +
      view.evidence.map(e => [
        '- **' + mdLiteral(e.title) + '**　' + mdLiteral(e.claim),
        '    ' + mdLiteral(e.reason),
        e.quote && '    引句　' + mdLiteral(e.quote),
        e.url && '    [打开原文对应页](' + e.url.replace(/\(/g, '%28').replace(/\)/g, '%29') + ')',
      ].filter(Boolean).join('  \n')).join('\n') : '',
    ...view.groups.map(markdownGroup),
  ];
  return sections.filter(Boolean).join('\n\n');
}

/** 复制单条消息保留出错与复核状态，不复制思考过程。 */
export function buildMessageCopyText(message: ChatMessage): string {
  return markdownMessage(message, false);
}

/** 将当前对话导出为 Markdown 全文 */
export function buildConversationMarkdown(options: {
  title: string;
  mode: ChatMode;
  messages: ChatMessage[];
}): string {
  const messages = options.messages.filter((m) => m.role !== 'system');
  const mode = options.mode === 'consultation' ? '会诊模式' : '问答模式';
  const header = [
    `# ${mdLiteral(options.title || '麻醉科会诊助手对话')}`,
    '',
    `- 模式：${mode}`,
    `- 导出时间：${formatTime(Date.now())}`,
    `- 消息数：${messages.length}`,
    '',
    '> 本导出由麻醉科会诊助手生成，仅供临床参考，不构成诊疗建议。',
  ].join('\n');
  const turns = messages.map((m, i) => [
    `## ${i + 1}. ${m.role === 'user' ? '用户' : '助手'}`,
    `*${formatTime(m.timestamp)}*`, markdownMessage(m, true),
  ].join('\n\n'));
  return [header, ...turns].join('\n\n---\n\n');
}

function citationsToHtml(group: CitationGroup): string {
  const items = group.items.map((c, i) => {
    const { label, meta, excerpt, url } = citationInfo(c);
    const title = url
      ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.pdfTitle || c.title)}</a>`
      : escapeHtml(c.pdfTitle || c.title);
    const n = group.offset + i + 1;
    const number = group.media ? '' : `<span class="cite-num">[${n}]</span> `;
    return `<li value="${n}">${number}<span class="badge badge-${escapeHtml(c.source || 'other')}">${label}</span>${title}` +
      (meta ? `<div class="cite-meta">${escapeHtml(meta)}</div>` : '') +
      (excerpt ? `<div class="cite-excerpt">${escapeHtml(excerpt)}</div>` : '') + '</li>';
  }).join('');
  return `<section class="citations"><h3>${group.label}</h3><ol>${items}</ol></section>`;
}

function printMessage(message: PrintableMessage, includeReasoning: boolean): string {
  const view = prepare(message);
  return [
    ...view.notices.map((notice) => `<p class="notice">${escapeHtml(notice)}</p>`),
    `<div class="turn-body">${renderBody(view.content)}</div>`,
    view.attachments ? `<p class="note">${escapeHtml(view.attachments)}</p>` : '',
    includeReasoning && view.reasoning
      ? `<details class="reasoning"><summary>思考过程</summary>${renderBody(view.reasoning)}</details>` : '',
    view.checks.length
      ? `<section class="review"><h3>事实复核</h3>${view.checks.map((s) => `<p>${escapeHtml(s)}</p>`).join('')}</section>` : '',
    view.evidence.length ? '<section class="review"><h3>引用核对（自动判读，需人工确认）</h3>' +
      view.evidence.map(e => '<p><strong>' + escapeHtml(e.title) + '</strong>　' + escapeHtml(e.claim) +
        '<br>' + escapeHtml(e.reason) + (e.quote ? '<br>引句　' + escapeHtml(e.quote) : '') +
        (e.url ? '　<a href="' + escapeHtml(e.url) + '" rel="noopener noreferrer">打开原文对应页</a>' : '') + '</p>'
      ).join('') + '</section>' : '',
    ...view.groups.map(citationsToHtml),
  ].join('\n');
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
.reasoning summary { font-weight: 600; color: #475569; }
.citations { margin-top: 0.85em; }
.citations h3 { font-size: 0.95rem; margin: 0.5em 0; }
.notice, .review { border-left: 3px solid #b45309; background: #fffbeb; padding: 0.55em 0.9em; margin: 0.7em 0; }
.review h3, .review p { margin: 0.25em 0; }
.review h3, .citations h3 { break-after: avoid; }
.citations ol { padding-left: 0; margin: 0.25em 0; list-style: none; }
.cite-excerpt { font-size: 12px; margin: 0.3em 0 0.8em; color: #334155; white-space: pre-wrap; }
.citations, .turn-body, .review, .notice { overflow-wrap: anywhere; }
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
      return `<section class="turn">
  <div class="turn-head">
    <span class="turn-role ${roleClass}">${idx + 1}. ${who}</span>
    <span class="turn-time">${escapeHtml(formatTime(m.timestamp))}</span>
  </div>
  ${printMessage(m, true)}
</section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'" />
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
  printHtml(buildConversationPrintHtml(options));
}

function printHtml(html: string): void {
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
export function buildMessagePrintHtml(options: PrintableMessage): string {
  const title = escapeHtml(options.title || '麻醉科会诊意见');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'" />
<title>${title}</title>
<style>${PRINT_STYLES}</style>
</head>
<body>
<header class="doc-header"><h1>${title}</h1></header>
<main>${printMessage(options, false)}</main>
<footer class="doc-footer">由麻醉科会诊助手生成 · ${escapeHtml(new Date().toLocaleDateString('zh-CN'))}</footer>
</body>
</html>`;
}

export function openMessagePrintView(options: PrintableMessage): void {
  printHtml(buildMessagePrintHtml(options));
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
