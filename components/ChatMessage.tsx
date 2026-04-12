'use client';

import { useState, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ChatMessage as ChatMessageType, ChatMode, Citation } from '@/lib/types';

const CONSULTATION_DISCLAIMER = '\n\n---\n\n> **免责声明**: 以上内容由AI辅助生成，仅供临床参考，不构成诊疗建议。所有临床决策须由具有执业资格的麻醉科医师根据患者实际情况做出。AI生成内容可能存在不准确之处，请结合最新指南和临床经验审慎判断。';

interface ChatMessageProps {
  message: ChatMessageType;
  isStreaming: boolean;
  mode?: ChatMode;
  onEdit?: (msgId: string) => void;
}

/* PLACEHOLDER:COPY_BUTTON */

/* PLACEHOLDER:EXPORT_BUTTON */

/* PLACEHOLDER:CITATION_ITEM */

/* PLACEHOLDER:CITATIONS_SECTION */

/* PLACEHOLDER:MAIN_COMPONENT */

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }, [text]);

  return (
    <button onClick={handleCopy} className="rounded p-1 text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-600 dark:hover:bg-slate-600 dark:hover:text-slate-300" title={copied ? '已复制' : '复制文本'}>
      {copied ? (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5 text-green-500">
          <path fillRule="evenodd" d="M12.416 3.376a.75.75 0 0 1 .208 1.04l-5 7.5a.75.75 0 0 1-1.154.114l-3-3a.75.75 0 0 1 1.06-1.06l2.353 2.353 4.493-6.74a.75.75 0 0 1 1.04-.207Z" clipRule="evenodd" />
        </svg>
      ) : (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5">
          <path d="M5.5 3.5A1.5 1.5 0 0 1 7 2h2.879a1.5 1.5 0 0 1 1.06.44l2.122 2.12a1.5 1.5 0 0 1 .439 1.061V9.5A1.5 1.5 0 0 1 12 11V3.5H7A1.5 1.5 0 0 1 5.5 3.5Z" />
          <path d="M3.5 5.5A1.5 1.5 0 0 1 5 4h3.379a1.5 1.5 0 0 1 1.06.44l2.122 2.12a1.5 1.5 0 0 1 .439 1.061V12.5A1.5 1.5 0 0 1 10.5 14H5a1.5 1.5 0 0 1-1.5-1.5v-7Z" />
        </svg>
      )}
    </button>
  );
}

function ExportPDFButton({ content, citations }: { content: string; citations?: Citation[] }) {
  const handleExport = useCallback(() => {
    const citationsHtml = citations && citations.length > 0
      ? `<hr><h3>参考文献</h3><ol>${citations.map((c) => {
          const badge = c.source === 'pubmed' ? '<span style="background:#dbeafe;color:#1d4ed8;padding:1px 6px;border-radius:4px;font-size:10px;margin-right:4px;">PubMed</span>' : c.source === 'metaso' ? '<span style="background:#f3e8ff;color:#7c3aed;padding:1px 6px;border-radius:4px;font-size:10px;margin-right:4px;">秘塔学术</span>' : '';
          return `<li>${badge}<a href="${c.link}">${c.title}</a>${c.authors?.length ? ` — ${c.authors.join(', ')}` : ''}${c.journal ? ` · ${c.journal}` : ''}${c.date ? ` (${c.date})` : ''}</li>`;
        }).join('')}</ol>`
      : '';

    const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="UTF-8"><title>麻醉科会诊意见</title>
<style>body{font-family:-apple-system,"Noto Sans SC",sans-serif;max-width:800px;margin:40px auto;padding:0 20px;line-height:1.8;color:#1e293b;font-size:14px}h1,h2,h3,h4{color:#334155;margin:1em 0 .5em}h1{font-size:1.3em;border-bottom:2px solid #e2e8f0;padding-bottom:.3em}table{width:100%;border-collapse:collapse;margin:.5em 0}th,td{border:1px solid #e2e8f0;padding:6px 10px;text-align:left;font-size:13px}th{background:#f1f5f9;font-weight:600}a{color:#2563eb}hr{border:none;border-top:1px solid #e2e8f0;margin:1em 0}blockquote{border-left:3px solid #cbd5e1;padding-left:.75em;color:#64748b;margin:.5em 0}@media print{body{margin:20px}}</style></head>
<body><h1>麻醉科会诊意见</h1><div>${content}</div>${citationsHtml}<hr><p style="text-align:center;color:#94a3b8;font-size:12px;">由麻醉科会诊助手生成 · ${new Date().toLocaleDateString('zh-CN')}</p></body></html>`;

    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const win = window.open(url, '_blank');
    if (win) {
      win.onload = () => { setTimeout(() => { win.print(); URL.revokeObjectURL(url); }, 300); };
    }
  }, [content, citations]);

  return (
    <button onClick={handleExport} className="rounded p-1 text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-600 dark:hover:bg-slate-600 dark:hover:text-slate-300" title="导出 PDF">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5">
        <path d="M8.75 2.75a.75.75 0 0 0-1.5 0v5.69L5.03 6.22a.75.75 0 0 0-1.06 1.06l3.5 3.5a.75.75 0 0 0 1.06 0l3.5-3.5a.75.75 0 0 0-1.06-1.06L8.75 8.44V2.75Z" />
        <path d="M3.5 9.75a.75.75 0 0 0-1.5 0v1.5A2.75 2.75 0 0 0 4.75 14h6.5A2.75 2.75 0 0 0 14 11.25v-1.5a.75.75 0 0 0-1.5 0v1.5c0 .69-.56 1.25-1.25 1.25h-6.5c-.69 0-1.25-.56-1.25-1.25v-1.5Z" />
      </svg>
    </button>
  );
}

function CitationItem({ citation, index }: { citation: Citation; index: number }) {
  const isPubMed = citation.source === 'pubmed';
  const isMetaso = citation.source === 'metaso';

  return (
    <li className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400">
      <span className="mt-px shrink-0 text-slate-400 dark:text-slate-500">[{index + 1}]</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          {isPubMed && (
            <span className="inline-flex shrink-0 items-center rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-900/50 dark:text-blue-300">
              PubMed
            </span>
          )}
          {isMetaso && (
            <span className="inline-flex shrink-0 items-center rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-semibold text-purple-700 dark:bg-purple-900/50 dark:text-purple-300">
              秘塔学术
            </span>
          )}
          <a
            href={citation.link}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-slate-300 hover:text-blue-600 hover:decoration-blue-400 dark:decoration-slate-600 dark:hover:text-blue-400 break-all"
          >
            {citation.title}
          </a>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-slate-400 dark:text-slate-500">
          {citation.authors && citation.authors.length > 0 && (
            <span>{citation.authors.slice(0, 3).join(', ')}{citation.authors.length > 3 ? ' et al.' : ''}</span>
          )}
          {citation.journal && <span>{citation.journal}</span>}
          {citation.date && <span>{citation.date}</span>}
          {citation.pmid && <span>PMID: {citation.pmid}</span>}
        </div>
      </div>
    </li>
  );
}

function CitationsSection({ citations }: { citations: Citation[] }) {
  const [open, setOpen] = useState(false);

  // Group by source
  const pubmedCitations = citations.filter((c) => c.source === 'pubmed');
  const metasoCitations = citations.filter((c) => c.source === 'metaso');
  const otherCitations = citations.filter((c) => !c.source);

  const totalCount = citations.length;

  return (
    <div className="mt-2 border-t border-slate-200 pt-2 dark:border-slate-700">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1 text-xs text-slate-400 hover:text-slate-500 dark:text-slate-500 dark:hover:text-slate-400"
      >
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className={`h-3 w-3 transition-transform ${open ? 'rotate-90' : ''}`}>
          <path d="M6.22 4.22a.75.75 0 0 1 1.06 0l3.25 3.25a.75.75 0 0 1 0 1.06l-3.25 3.25a.75.75 0 0 1-1.06-1.06L8.94 8 6.22 5.28a.75.75 0 0 1 0-1.06Z" />
        </svg>
        参考文献 ({totalCount})
        {pubmedCitations.length > 0 && metasoCitations.length > 0 && (
          <span className="ml-1 text-[10px] text-slate-300 dark:text-slate-600">
            PubMed:{pubmedCitations.length} · 秘塔:{metasoCitations.length}
          </span>
        )}
      </button>
      {open && (
        <div className="mt-2 space-y-3">
          {/* PubMed section */}
          {pubmedCitations.length > 0 && (
            <div>
              {metasoCitations.length > 0 && (
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-blue-500 dark:text-blue-400">PubMed ({pubmedCitations.length})</p>
              )}
              <ul className="space-y-2">
                {pubmedCitations.map((c, idx) => (
                  <CitationItem key={`pubmed-${idx}`} citation={c} index={idx} />
                ))}
              </ul>
            </div>
          )}
          {/* Metaso section */}
          {metasoCitations.length > 0 && (
            <div>
              {pubmedCitations.length > 0 && (
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-purple-500 dark:text-purple-400">秘塔学术 ({metasoCitations.length})</p>
              )}
              <ul className="space-y-2">
                {metasoCitations.map((c, idx) => (
                  <CitationItem key={`metaso-${idx}`} citation={c} index={pubmedCitations.length + idx} />
                ))}
              </ul>
            </div>
          )}
          {/* Other (no source) */}
          {otherCitations.length > 0 && (
            <ul className="space-y-2">
              {otherCitations.map((c, idx) => (
                <CitationItem key={`other-${idx}`} citation={c} index={pubmedCitations.length + metasoCitations.length + idx} />
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export default function ChatMessage({ message, isStreaming, mode, onEdit }: ChatMessageProps) {
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const isUser = message.role === 'user';

  return (
    <div className={`group flex items-end gap-1.5 ${isUser ? 'justify-end' : 'justify-start'}`}>
      {/* Edit button for user messages */}
      {isUser && onEdit && !isStreaming && (
        <button
          onClick={() => onEdit(message.id)}
          className="mb-1 rounded p-1.5 text-slate-300 opacity-100 transition-all hover:bg-slate-100 hover:text-slate-500 sm:opacity-0 sm:group-hover:opacity-100 dark:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-400"
          title="编辑重发"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5">
            <path d="M13.488 2.513a1.75 1.75 0 0 0-2.475 0L6.75 6.774a2.75 2.75 0 0 0-.596.892l-.848 2.047a.75.75 0 0 0 .98.98l2.047-.848a2.75 2.75 0 0 0 .892-.596l4.261-4.262a1.75 1.75 0 0 0 0-2.474Z" />
            <path d="M4.75 3.5c-.69 0-1.25.56-1.25 1.25v6.5c0 .69.56 1.25 1.25 1.25h6.5c.69 0 1.25-.56 1.25-1.25V9A.75.75 0 0 1 14 9v2.25A2.75 2.75 0 0 1 11.25 14h-6.5A2.75 2.75 0 0 1 2 11.25v-6.5A2.75 2.75 0 0 1 4.75 2H7a.75.75 0 0 1 0 1.5H4.75Z" />
          </svg>
        </button>
      )}
      <div className={`relative max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed sm:max-w-[85%] sm:px-4 sm:py-3 ${isUser ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200'}`}>
        {/* Reasoning section */}
        {!isUser && message.reasoning && (
          <div className="mb-2">
            <button onClick={() => setReasoningOpen((v) => !v)} className="flex items-center gap-1 text-xs text-slate-400 hover:text-slate-500 dark:text-slate-500 dark:hover:text-slate-400">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className={`h-3 w-3 transition-transform ${reasoningOpen ? 'rotate-90' : ''}`}>
                <path d="M6.22 4.22a.75.75 0 0 1 1.06 0l3.25 3.25a.75.75 0 0 1 0 1.06l-3.25 3.25a.75.75 0 0 1-1.06-1.06L8.94 8 6.22 5.28a.75.75 0 0 1 0-1.06Z" />
              </svg>
              思考过程
            </button>
            {reasoningOpen && (
              <div className="mt-1 border-l-2 border-slate-300 pl-3 text-xs italic text-slate-400 whitespace-pre-wrap dark:border-slate-600 dark:text-slate-500">
                {message.reasoning}
              </div>
            )}
          </div>
        )}

        {/* Message content */}
        <div className="chat-markdown">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>
            {message.content + (!isUser && !isStreaming && mode === 'consultation' && message.content && !message.content.includes('**错误**') ? CONSULTATION_DISCLAIMER : '')}
          </ReactMarkdown>
        </div>

        {/* Streaming indicator */}
        {isStreaming && (
          <span className="inline-block h-4 w-1 animate-pulse bg-slate-400 align-middle dark:bg-slate-500" />
        )}

        {/* Citations */}
        {!isUser && message.citations && message.citations.length > 0 && (
          <CitationsSection citations={message.citations} />
        )}

        {/* Action buttons */}
        {!isUser && !isStreaming && message.content && (
          <div className="mt-1.5 flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100">
            <CopyButton text={message.content} />
            <ExportPDFButton content={message.content} citations={message.citations} />
          </div>
        )}
      </div>
    </div>
  );
}
