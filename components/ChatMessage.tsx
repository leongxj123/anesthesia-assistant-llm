'use client';

import { useState, useCallback, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ChatMessage as ChatMessageType, ChatMode, Citation } from '@/lib/types';
import { normalizeMarkdownEmphasis } from '@/lib/markdown-normalize';
import { extractCitedRefIndices, pruneCitationsToReferenced } from '@/lib/citation-utils';
import { openMessagePrintView } from '@/lib/export-conversation';
import {
  decorateSourceMarkerNodes,
  type SourceMarkerClickHandler,
} from '@/lib/source-markers';
import {
  decorateFactCheckMarkNodes,
  pickMediaCitations,
  stripFactCheckMarks,
  type FactCheckMarkClickHandler,
} from '@/lib/fact-check-display';
import { unmatchedFactCheckIssues, type FactCheckIssue } from '@/lib/reply-fact-check';
import type { Components } from 'react-markdown';
import SourcePreviewModal, { type SourcePreviewState } from '@/components/SourcePreviewModal';

function buildMarkdownComponents(
  onSourceClick?: SourceMarkerClickHandler,
  onFactCheckClick?: FactCheckMarkClickHandler,
  factCheckIssues?: FactCheckIssue[]
): Components {
  // 先徽章、再划线：避免 ⟪…[参考文献]…⟫ 形成嵌套 button
  const decorate = (children: React.ReactNode) =>
    decorateFactCheckMarkNodes(
      decorateSourceMarkerNodes(children, { onClick: onSourceClick }),
      {
        onClick: onFactCheckClick,
        issues: factCheckIssues,
      }
    );
  return {
    p: ({ children, ...props }) => <p {...props}>{decorate(children)}</p>,
    li: ({ children, ...props }) => <li {...props}>{decorate(children)}</li>,
    td: ({ children, ...props }) => <td {...props}>{decorate(children)}</td>,
    th: ({ children, ...props }) => <th {...props}>{decorate(children)}</th>,
    blockquote: ({ children, ...props }) => (
      <blockquote {...props}>{decorate(children)}</blockquote>
    ),
    h1: ({ children, ...props }) => <h1 {...props}>{decorate(children)}</h1>,
    h2: ({ children, ...props }) => <h2 {...props}>{decorate(children)}</h2>,
    h3: ({ children, ...props }) => <h3 {...props}>{decorate(children)}</h3>,
    h4: ({ children, ...props }) => <h4 {...props}>{decorate(children)}</h4>,
  };
}

const CONSULTATION_DISCLAIMER = '\n\n---\n\n> **免责声明**: 以上内容由AI辅助生成，仅供临床参考，不构成诊疗建议。所有临床决策须由具有执业资格的麻醉科医师根据患者实际情况做出。AI生成内容可能存在不准确之处，请结合最新指南和临床经验审慎判断。';

interface ChatMessageProps {
  message: ChatMessageType;
  isStreaming: boolean;
  mode?: ChatMode;
  onEdit?: (msgId: string) => void;
  /** 重新生成该条助手回复（会截断其后内容并以对应用户消息重发） */
  onRegenerate?: (assistantMsgId: string) => void;
}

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
    openMessagePrintView({ content, citations });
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

function CitationItem({ citation, refNumber }: { citation: Citation; refNumber: number }) {
  const isPubMed = citation.source === 'pubmed';
  const isMetaso = citation.source === 'metaso';
  const isDeepseek = citation.source === 'deepseek';

  return (
    <li className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400">
      <span className="mt-px shrink-0 text-slate-400 dark:text-slate-500">[{refNumber}]</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          {isPubMed && (
            <span className="inline-flex shrink-0 items-center rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-900/50 dark:text-blue-300">
              PubMed
            </span>
          )}
          {isMetaso && (
            <span className="inline-flex shrink-0 items-center rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-semibold text-purple-700 dark:bg-purple-900/50 dark:text-purple-300">
              {citation.metasoScope === 'document'
                ? '秘塔文库'
                : citation.metasoScope === 'image'
                  ? '秘塔图片'
                  : citation.metasoScope === 'video'
                    ? '秘塔视频'
                    : '秘塔学术'}
            </span>
          )}
          {isDeepseek && (
            <span className="inline-flex shrink-0 items-center rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">
              DeepSeek联网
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

function CitationsSection({
  citations,
  content,
}: {
  citations: Citation[];
  /** 按正文实际引用筛选附录，编号与正文 [参考文献 n] 一致 */
  content?: string;
}) {
  const [open, setOpen] = useState(false);

  const pruned = content
    ? pruneCitationsToReferenced(content, citations)
    : { citations, refNumbers: citations.map((_, i) => i + 1) };
  const items = pruned.citations.map((c, i) => ({
    c,
    n: pruned.refNumbers[i] ?? i + 1,
  }));
  const totalCount = items.length;
  const deepseekN = items.filter((x) => x.c.source === 'deepseek').length;
  const pubmedN = items.filter((x) => x.c.source === 'pubmed').length;
  const metasoN = items.filter((x) => x.c.source === 'metaso').length;
  const parts: string[] = [];
  if (deepseekN) parts.push(`联网:${deepseekN}`);
  if (pubmedN) parts.push(`PubMed:${pubmedN}`);
  if (metasoN) parts.push(`秘塔:${metasoN}`);

  if (totalCount === 0) return null;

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
        {parts.length > 0 && (
          <span className="ml-1 text-[10px] text-slate-300 dark:text-slate-600">{parts.join(' · ')}</span>
        )}
      </button>
      {open && (
        <ul className="mt-2 space-y-2">
          {items.map(({ c, n }) => (
            <CitationItem key={`${c.link || c.title}-${n}`} citation={c} refNumber={n} />
          ))}
        </ul>
      )}
    </div>
  );
}

export default function ChatMessage({ message, isStreaming, mode, onEdit, onRegenerate }: ChatMessageProps) {
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const [sourcePreview, setSourcePreview] = useState<SourcePreviewState | null>(null);
  const isUser = message.role === 'user';

  const aligned = useMemo(() => {
    // 正文编号冻结：展示层不得 remap [参考文献 n]。附录按引用筛选，预览仍用完整池下标。
    if (isUser || !message.citations?.length) {
      return { content: message.content, citations: message.citations };
    }
    if (isStreaming) {
      return { content: message.content, citations: message.citations };
    }
    const used = extractCitedRefIndices(message.content || '').filter(
      (n) => n <= message.citations!.length
    );
    if (used.length === 0) {
      return { content: message.content, citations: undefined };
    }
    return { content: message.content, citations: message.citations };
  }, [isUser, isStreaming, message.content, message.citations]);

  const mediaCitations = useMemo(() => {
    const fromMsg = message.mediaCitations || [];
    const fromCites = pickMediaCitations(message.citations) as Citation[];
    const seen = new Set<string>();
    const out: Citation[] = [];
    for (const c of [...fromMsg, ...fromCites]) {
      const key = (c.link || '').toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(c);
    }
    return out;
  }, [message.citations, message.mediaCitations]);

  const orphanIssues = useMemo(() => {
    if (!message.factCheck?.issues?.length) return [] as FactCheckIssue[];
    return unmatchedFactCheckIssues(message.content || '', message.factCheck.issues);
  }, [message.content, message.factCheck]);

  const onSourceClick = useCallback<SourceMarkerClickHandler>(
    (info) => {
      setSourcePreview({
        info,
        citations: aligned.citations || [],
        mediaCitations:
          info.kind === 'expert' || info.kind === 'guide' || info.kind === 'other'
            ? mediaCitations
            : undefined,
      });
    },
    [aligned.citations, mediaCitations]
  );

  const onFactCheckClick = useCallback<FactCheckMarkClickHandler>(
    (quote, issue) => {
      setSourcePreview({
        info: {
          kind: 'expert',
          full: quote,
          label: '待核对',
          refIndices: [],
          sourceText: '复核划线',
          contextHint: quote,
        },
        citations: aligned.citations || [],
        factCheckIssue: issue || {
          quote,
          what: '该片段经复核标记为待核对',
          action: '请人工核对文献摘录或改为「证据不足/未核实」',
        },
        mediaCitations,
      });
    },
    [aligned.citations, mediaCitations]
  );

  const markdownComponents = useMemo(
    () =>
      buildMarkdownComponents(
        isUser ? undefined : onSourceClick,
        isUser ? undefined : onFactCheckClick,
        isUser ? undefined : message.factCheck?.issues
      ),
    [isUser, onSourceClick, onFactCheckClick, message.factCheck?.issues]
  );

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

        {isUser && message.images && message.images.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {message.images.map((img) => (
              <a key={img.name} href={img.dataUrl} target="_blank" rel="noopener noreferrer" className="block">
                {/* data URL 预览，next/image 不适用 */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={img.dataUrl}
                  alt={img.name}
                  className="h-20 w-20 rounded-lg border border-white/30 object-cover"
                />
              </a>
            ))}
          </div>
        )}

        {/* Message content */}
        <div className="chat-markdown">
          <ReactMarkdown
            remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
            components={markdownComponents}
          >
            {normalizeMarkdownEmphasis(
              aligned.content +
                (!isUser &&
                !isStreaming &&
                mode === 'consultation' &&
                aligned.content &&
                !aligned.content.includes('**错误**') &&
                !aligned.content.includes('免责声明')
                  ? CONSULTATION_DISCLAIMER
                  : '')
            )}
          </ReactMarkdown>
        </div>

        {/* Streaming indicator */}
        {isStreaming && (
          <span className="inline-block h-4 w-1 animate-pulse bg-slate-400 align-middle dark:bg-slate-500" />
        )}

        {/* 复核：优先点正文划线 / 徽章；未能划上线的问题保留可点条目 */}
        {!isUser && !isStreaming && message.factCheck && (
          <div
            className={`mt-2 text-[11px] ${
              message.factCheck.status === 'revised'
                ? 'text-amber-700 dark:text-amber-300'
                : 'text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {message.factCheck.status === 'revised' ? (
              <>
                <p>已复核 · 正文划线由本地关键句/数字定位（未改写原文）；点击划线或「证据不足」查看说明</p>
                {orphanIssues.length > 0 && (
                  <ul className="mt-1.5 space-y-1">
                    {orphanIssues.slice(0, 6).map((issue, i) => (
                      <li key={i}>
                        <button
                          type="button"
                          className="w-full rounded-md border border-amber-200/80 bg-amber-50/80 px-2 py-1.5 text-left text-[11px] text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100 dark:hover:bg-amber-950/70"
                          onClick={() =>
                            onFactCheckClick(issue.quote || issue.what, issue)
                          }
                        >
                          <span className="font-medium">{issue.what}</span>
                          {issue.action && (
                            <span className="mt-0.5 block opacity-80">建议：{issue.action}</span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p>已复核 · 数字与引用未见明显无据项</p>
            )}
          </div>
        )}

        {/* Citations — 仅正文实际引用 */}
        {!isUser && aligned.citations && aligned.citations.length > 0 && (
          <CitationsSection citations={aligned.citations} content={aligned.content} />
        )}

        {/* Action buttons */}
        {!isUser && !isStreaming && aligned.content && (
          <div className="mt-1.5 flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100">
            <CopyButton text={stripFactCheckMarks(aligned.content)} />
            <ExportPDFButton
              content={stripFactCheckMarks(aligned.content)}
              citations={aligned.citations}
            />
            {onRegenerate && (
              <button
                type="button"
                onClick={() => onRegenerate(message.id)}
                className="rounded p-1 text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-600 dark:hover:bg-slate-600 dark:hover:text-slate-300"
                title="重新生成"
              >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5">
                  <path
                    fillRule="evenodd"
                    d="M13.836 2.477a.75.75 0 0 1 .026 1.06l-1.54 1.626a6.5 6.5 0 1 1-1.07-1.07l1.626-1.54a.75.75 0 0 1 1.06-.026ZM8 3.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Z"
                    clipRule="evenodd"
                  />
                </svg>
              </button>
            )}
          </div>
        )}
      </div>

      {!isUser && (
        <SourcePreviewModal preview={sourcePreview} onClose={() => setSourcePreview(null)} />
      )}
    </div>
  );
}
