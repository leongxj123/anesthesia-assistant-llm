'use client';

import { createElement, useState, useCallback, useMemo, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ChatMessage as ChatMessageType, ChatMode, Citation, EvidenceCheck } from '@/lib/types';
import { EvidenceReview } from '@/components/EvidenceReview';
import { draftReviewNotice } from '@/lib/evidence-labels';
import { citationProvenance } from '@/lib/citation-quality';
import { normalizeMarkdownEmphasis } from '@/lib/markdown-normalize';
import { citationAuthors, citationDate, extractCitedRefIndices } from '@/lib/citation-utils';
import { buildMessageCopyText, openMessagePrintView } from '@/lib/export-conversation';
import {
  decorateSourceMarkerNodes,
  type SourceMarkerClickHandler,
} from '@/lib/source-markers';
import {
  decorateFactCheckMarkNodes,
  pickMediaCitations,
  type FactCheckMarkClickHandler,
} from '@/lib/fact-check-display';
import { prepareFactCheckView, type FactCheckIssue } from '@/lib/reply-fact-check';
import { summarizeEvidence } from '@/lib/evidence-summary';
import { retrievalFeedback } from '@/lib/source-report';
import type { Components, ExtraProps } from 'react-markdown';
import { AnswerSections, ScrollableTable, sectionizeAnswer } from '@/components/AnswerSections';
import SourcePreviewModal, { type SourcePreviewState } from '@/components/SourcePreviewModal';

function buildMarkdownComponents(
  onSourceClick?: SourceMarkerClickHandler,
  onFactCheckClick?: FactCheckMarkClickHandler,
  factCheckIssues?: FactCheckIssue[],
  evidenceChecks?: EvidenceCheck[]
): Components {
  // 先徽章、再划线：避免 ⟪…[参考文献]…⟫ 形成嵌套 button
  const decorate = (children: React.ReactNode) =>
    decorateFactCheckMarkNodes(
      decorateSourceMarkerNodes(children, { onClick: onSourceClick, evidenceChecks }),
      {
        onClick: onFactCheckClick,
        issues: factCheckIssues,
      }
    );
  const tagged = (tag: 'p' | 'li' | 'td' | 'th' | 'blockquote' | 'h1' | 'h2' | 'h3' | 'h4') =>
    function MarkdownBlock({ children, ...attributes }: React.HTMLAttributes<HTMLElement> & ExtraProps) {
      // react-markdown passes its AST node as metadata, not as an HTML attribute.
      delete attributes.node;
      return createElement(tag, attributes, decorate(children));
    };
  return {
    table: ScrollableTable,
    section: AnswerSections,
    p: tagged('p'),
    li: tagged('li'),
    td: tagged('td'),
    th: tagged('th'),
    blockquote: tagged('blockquote'),
    h1: tagged('h1'),
    h2: tagged('h2'),
    h3: tagged('h3'),
    h4: tagged('h4'),
  };
}

const CONSULTATION_DISCLAIMER = '\n\n---\n\n> **免责声明**: 以上内容由AI辅助生成，仅供临床参考，不构成诊疗建议。所有临床决策须由具有执业资格的麻醉科医师根据患者实际情况做出。AI生成内容可能存在不准确之处，请结合最新指南和临床经验审慎判断。';

interface ChatMessageProps {
  message: ChatMessageType;
  isStreaming: boolean;
  mode?: ChatMode;
  statusBar?: React.ReactNode;
  onEdit?: (msgId: string) => void;
  onContinue?: (assistantMsgId: string) => void;
  onAudit?: (messageId: string) => void;
  auditing?: boolean;
  /** 重新生成该条助手回复（会截断其后内容并以对应用户消息重发） */
  onRegenerate?: (assistantMsgId: string) => void;
}

function CopyButton({ message }: { message: ChatMessageType }) {
  const [label, setLabel] = useState('复制');
  const reset = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(reset.current), []);

  const handleCopy = useCallback(async () => {
    const text = buildMessageCopyText(message);
    let success = false;
    try {
      await navigator.clipboard.writeText(text);
      success = true;
    } catch {
      const previous = document.activeElement;
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.readOnly = true;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      try {
        ta.select();
        success = document.execCommand('copy');
      } catch {
        success = false;
      } finally {
        ta.remove();
        if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
      }
    }
    setLabel(success ? '已复制' : '复制失败');
    clearTimeout(reset.current);
    reset.current = setTimeout(() => setLabel('复制'), 2500);
  }, [message]);

  return (
    <button type="button" onClick={handleCopy} className="message-action" title="复制文本">
      {label === '已复制' ? (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5 text-green-500">
          <path fillRule="evenodd" d="M12.416 3.376a.75.75 0 0 1 .208 1.04l-5 7.5a.75.75 0 0 1-1.154.114l-3-3a.75.75 0 0 1 1.06-1.06l2.353 2.353 4.493-6.74a.75.75 0 0 1 1.04-.207Z" clipRule="evenodd" />
        </svg>
      ) : (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5">
          <path d="M5.5 3.5A1.5 1.5 0 0 1 7 2h2.879a1.5 1.5 0 0 1 1.06.44l2.122 2.12a1.5 1.5 0 0 1 .439 1.061V9.5A1.5 1.5 0 0 1 12 11V3.5H7A1.5 1.5 0 0 1 5.5 3.5Z" />
          <path d="M3.5 5.5A1.5 1.5 0 0 1 5 4h3.379a1.5 1.5 0 0 1 1.06.44l2.122 2.12a1.5 1.5 0 0 1 .439 1.061V12.5A1.5 1.5 0 0 1 10.5 14H5a1.5 1.5 0 0 1-1.5-1.5v-7Z" />
        </svg>
      )}
      <span aria-live="polite">{label}</span>
    </button>
  );
}

function ExportPDFButton({ message }: { message: ChatMessageType }) {
  const handleExport = useCallback(() => {
    openMessagePrintView(message);
  }, [message]);

  return (
    <button type="button" onClick={handleExport} className="message-action" title="导出 PDF">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5">
        <path d="M8.75 2.75a.75.75 0 0 0-1.5 0v5.69L5.03 6.22a.75.75 0 0 0-1.06 1.06l3.5 3.5a.75.75 0 0 0 1.06 0l3.5-3.5a.75.75 0 0 0-1.06-1.06L8.75 8.44V2.75Z" />
        <path d="M3.5 9.75a.75.75 0 0 0-1.5 0v1.5A2.75 2.75 0 0 0 4.75 14h6.5A2.75 2.75 0 0 0 14 11.25v-1.5a.75.75 0 0 0-1.5 0v1.5c0 .69-.56 1.25-1.25 1.25h-6.5c-.69 0-1.25-.56-1.25-1.25v-1.5Z" />
      </svg>
      导出 PDF
    </button>
  );
}

function CitationItem({ citation, refNumber }: { citation: Citation; refNumber?: number }) {
  const isPubMed = citation.source === 'pubmed';
  const isMetaso = citation.source === 'metaso';
  const isDeepseek = citation.source === 'deepseek';

  return (
    <li className="flex items-start gap-2.5 py-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
      {refNumber && <span className="shrink-0 font-medium tabular-nums text-[var(--answer-link)]">[{refNumber}]</span>}
      <div className="min-w-0 flex-1">
        <div className="space-x-1.5">
          {isPubMed && (
            <span className="inline-block rounded-md bg-blue-50 px-1.5 py-0.5 text-xs font-medium text-blue-700 dark:bg-blue-900/50 dark:text-blue-300">
              PubMed
            </span>
          )}
          {isMetaso && (
            <span className="inline-block rounded-md bg-teal-50 px-1.5 py-0.5 text-xs font-medium text-teal-800 dark:bg-teal-900/50 dark:text-teal-300">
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
            <span className="inline-block rounded-md bg-indigo-50 px-1.5 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300">
              DeepSeek联网
            </span>
          )}
          <a
            href={citation.link}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[var(--answer-title)] underline decoration-slate-300 underline-offset-4 hover:text-[var(--answer-link)] hover:decoration-blue-400 dark:decoration-slate-600"
          >
            {citation.pdfTitle || citation.title}
          </a>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs leading-relaxed text-[var(--answer-muted)]">
          {refNumber && <span>{citationProvenance(citation)}</span>}
          {citation.authors && citation.authors.length > 0 && (
            <span>{citationAuthors(citation, 3)}</span>
          )}
          {citation.journal && <span>{citation.journal}</span>}
          {citation.date && <span>{citationDate(citation)}</span>}
          {citation.pmid && <span>PMID {citation.pmid}</span>}
          {citation.doi && <span className="break-all">DOI {citation.doi}</span>}
          {citation.publicationTypes?.length ? <span>{citation.publicationTypes.join(' · ')}</span> : null}
        </div>
        {refNumber && (citation.abstract || (!citation.excerptOmitted && citation.snippet) ? (
          <details className="mt-1">
            <summary className="answer-disclosure font-medium text-[var(--answer-link)]">
              {citation.abstract ? '查看摘要' : '查看检索摘录'}
            </summary>
            {!citation.abstract && (
              <p className="text-xs text-amber-900 dark:text-amber-200">检索摘录可能有识别错误，请以原文为准。</p>
            )}
            <p className="mt-1 whitespace-pre-wrap border-l-2 border-[var(--answer-line)] pl-3 leading-7">{citation.abstract || citation.snippet}</p>
          </details>
        ) : citation.pdfUrl && (citation.pdfStatus === 'read' || citation.pdfStatus === 'partial')
          ? <p className="mt-1 text-xs leading-relaxed">
              {citation.excerptOmitted && '检索摘录未能在单页完整复现，已隐藏。'}
              <a href={citation.pdfUrl} target="_blank" rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center text-blue-700 hover:underline dark:text-blue-300">打开 PDF 核对</a>
            </p>
          : <p className="mt-1">仅有题录，请打开原文核对。</p>)}
      </div>
    </li>
  );
}

function CitationsSection({ citations, heading = '参考文献', offset = 0, media }: {
  citations: Citation[]; heading?: string; offset?: number; media?: boolean;
}) {
  const [open, setOpen] = useState(false);

  const totalCount = citations.length;
  const deepseekN = citations.filter((c) => c.source === 'deepseek').length;
  const pubmedN = citations.filter((c) => c.source === 'pubmed').length;
  const metasoN = citations.filter((c) => c.source === 'metaso').length;
  const parts: string[] = [];
  if (deepseekN) parts.push(`联网:${deepseekN}`);
  if (pubmedN) parts.push(`PubMed:${pubmedN}`);
  if (metasoN) parts.push(`秘塔:${metasoN}`);

  if (totalCount === 0) return null;

  return (
    <div className="mt-2 border-t border-[var(--answer-line)] pt-1.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="answer-disclosure rounded-lg text-sm font-semibold text-[var(--answer-title)] hover:text-[var(--answer-link)]"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="size-[18px] shrink-0 text-[var(--answer-link)]">
          <path d="M12 6C9 4 6 4 2 5v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1Zm0 0v14" />
        </svg>
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
          <span>{heading} ({totalCount})</span>
          {parts.length > 0 && (
            <span className="text-xs font-normal text-[var(--answer-muted)]">{parts.join(' · ')}</span>
          )}
        </span>
      </button>
      {open && (
        <ul className="divide-y divide-[var(--answer-line)]">
          {citations.map((c, idx) => (
            <CitationItem key={`${c.link || c.title}-${idx + 1}`} citation={c} refNumber={media ? undefined : offset + idx + 1} />
          ))}
        </ul>
      )}
    </div>
  );
}

export default function ChatMessage({ message: rawMessage, isStreaming, mode, statusBar, onEdit, onRegenerate, onContinue, auditing, onAudit }: ChatMessageProps) {
  const message = useMemo(() => prepareFactCheckView(rawMessage), [rawMessage]);
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const [sourcePreview, setSourcePreview] = useState<SourcePreviewState | null>(null);
  const isUser = message.role === 'user';
  const reviewDetails = useRef<HTMLDetailsElement>(null);
  const reviewCount = message.factCheck?.issues?.length ?? 0;

  const aligned = useMemo(
    () => ({ content: message.content, citations: message.citations }),
    [message.content, message.citations]
  );

  const mediaCitations = useMemo(() => {
    const fromMsg = message.mediaCitations || [];
    const fromCites = pickMediaCitations(message.citations);
    const seen = new Set<string>();
    const out: Citation[] = [];
    for (const c of [...fromMsg, ...fromCites]) {
      const key = c.link?.trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(c);
    }
    return out;
  }, [message.citations, message.mediaCitations]);

  const reviewPool = useMemo(() => [...(message.citations || []), ...(message.reviewCitations || [])],
    [message.citations, message.reviewCitations]);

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
          refIndices: extractCitedRefIndices([quote, issue?.what, issue?.action].join(' ')),
          sourceText: '复核划线',
          contextHint: issue ? issue.quote : quote,
        },
        citations: reviewPool,
        factCheckIssue: issue || {
          quote,
          what: '该片段经复核标记为待核对',
          action: '请人工核对文献摘录或改为「证据不足/未核实」',
        },
        mediaCitations,
      });
    },
    [reviewPool, mediaCitations]
  );

  const markdownComponents = useMemo(
    () =>
      buildMarkdownComponents(
        isUser || message.generation === 'streaming' ? undefined : onSourceClick,
        isUser ? undefined : onFactCheckClick,
        isUser ? undefined : message.factCheck?.issues,
        isUser ? undefined : message.evidenceChecks || []
      ),
    [isUser, onSourceClick, onFactCheckClick, message.factCheck?.issues, message.generation, message.evidenceChecks]
  );
  const conflicts = useMemo(() => summarizeEvidence(message.evidenceChecks || []).conflicts, [message.evidenceChecks]);
  const { hint, details, alerts } = retrievalFeedback(message);
  const warnings = statusBar || !hint ? alerts : [hint, ...alerts];

  return (
    <div className={`flex min-w-0 items-end gap-1.5 ${isUser ? 'justify-end' : 'justify-start'}`}>
      {/* Edit button for user messages */}
      {isUser && onEdit && !isStreaming && (
        <button
          type="button"
          aria-label="编辑重发"
          onClick={() => onEdit(message.id)}
          className="message-action h-11 w-11 shrink-0"
          title="编辑重发"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5">
            <path d="M13.488 2.513a1.75 1.75 0 0 0-2.475 0L6.75 6.774a2.75 2.75 0 0 0-.596.892l-.848 2.047a.75.75 0 0 0 .98.98l2.047-.848a2.75 2.75 0 0 0 .892-.596l4.261-4.262a1.75 1.75 0 0 0 0-2.474Z" />
            <path d="M4.75 3.5c-.69 0-1.25.56-1.25 1.25v6.5c0 .69.56 1.25 1.25 1.25h6.5c.69 0 1.25-.56 1.25-1.25V9A.75.75 0 0 1 14 9v2.25A2.75 2.75 0 0 1 11.25 14h-6.5A2.75 2.75 0 0 1 2 11.25v-6.5A2.75 2.75 0 0 1 4.75 2H7a.75.75 0 0 1 0 1.5H4.75Z" />
          </svg>
        </button>
      )}
      <div className={`relative min-w-0 text-[15px] leading-relaxed sm:text-base ${isUser ? 'message-user max-w-[88%] rounded-2xl bg-blue-600 px-3.5 py-2.5 text-white sm:max-w-[85%] sm:px-4 sm:py-3' : 'message-answer w-full text-slate-800 dark:text-slate-100'}`}>
        {!isUser && statusBar}
        {!isUser && !statusBar && (warnings.length > 0 || details.length > 0) && (
          <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] leading-5 text-amber-900 [overflow-wrap:anywhere] dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            {warnings.map(warning => <p key={warning}>{warning}</p>)}
            {details.length > 0 && (
              <details>
                <summary className="answer-disclosure font-medium">检索详情</summary>
                {details.map(text => <p key={text}>{text}</p>)}
              </details>
            )}
          </div>
        )}
        {/* Reasoning section */}
        {!isUser && message.reasoning && (
          <div className="mb-2">
            <button type="button" aria-expanded={reasoningOpen} onClick={() => setReasoningOpen((v) => !v)} className="flex min-h-11 flex-wrap items-center gap-x-1 gap-y-0.5 rounded-lg text-left text-sm font-medium text-slate-600 hover:text-blue-700 dark:text-slate-300 dark:hover:text-blue-300">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className={`h-3 w-3 transition-transform ${reasoningOpen ? 'rotate-90' : ''}`}>
                <path d="M6.22 4.22a.75.75 0 0 1 1.06 0l3.25 3.25a.75.75 0 0 1 0 1.06l-3.25 3.25a.75.75 0 0 1-1.06-1.06L8.94 8 6.22 5.28a.75.75 0 0 1 0-1.06Z" />
              </svg>
              思考过程
            </button>
            {reasoningOpen && (
              <div className="mt-1 border-l-2 border-slate-300 pl-3 text-sm text-slate-600 whitespace-pre-wrap dark:border-slate-600 dark:text-slate-300">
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
        {!isUser && !isStreaming && !message.generation && reviewCount > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-x-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
            <span className="min-w-0 flex-[1_1_20rem]">{draftReviewNotice(reviewCount)}</span>
            <button type="button" className="min-h-11 font-medium underline underline-offset-4" onClick={() => {
              const details = reviewDetails.current;
              if (!details) return;
              details.open = true;
              details.querySelector('summary')?.focus({ preventScroll: true });
              details.scrollIntoView({ block: 'start' });
            }}>查看复核意见</button>
          </div>
        )}
        {!isUser && conflicts > 0 && (
          <p role="status" className="mb-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
            有 {conflicts} 处引用与所引资料冲突。请先查看冲突标记并核对原文，勿直接采纳相关结论。
          </p>
        )}
        <div className="chat-markdown">
          <ReactMarkdown
            remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
            rehypePlugins={!isUser && !isStreaming && !message.generation ? [sectionizeAnswer] : []}
            components={markdownComponents}
          >
            {normalizeMarkdownEmphasis(
              aligned.content +
                (!isUser &&
                !isStreaming &&
                mode === 'consultation' &&
                aligned.content &&
                !aligned.content.includes('**错误**') &&
                !/(?:免责声明|仅供临床参考[，,、\s]*不构成诊疗建议)/.test(aligned.content)
                  ? CONSULTATION_DISCLAIMER
                  : '')
            )}
          </ReactMarkdown>
        </div>

        {/* Streaming indicator */}
        {isStreaming && (
          <span className="inline-block h-4 w-1 animate-pulse bg-slate-400 align-middle dark:bg-slate-500" />
        )}

        {!isUser && !isStreaming && message.generation && (
          <div role="status" className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100">
            <p>{message.generationError || '生成中断'} · 回答未完成</p>
            <div className="mt-1 flex gap-4 font-medium">
              {onContinue && message.content.trim() && (
                <button type="button" className="min-h-11 underline" onClick={() => onContinue(message.id)}>继续生成</button>
              )}
              {onRegenerate && (
                <button type="button" className="min-h-11 underline" onClick={() => onRegenerate(message.id)}>重新生成</button>
              )}
            </div>
          </div>
        )}
        {!isUser && statusBar && warnings.length > 0 && (
          <div className="mt-2 space-y-1 text-xs text-amber-800 dark:text-amber-300" role="status">
            {warnings.map((warning) => <p key={warning}>{warning}</p>)}
          </div>
        )}
        {!isUser && !isStreaming && !message.generation && (
          <EvidenceReview message={message} onOpen={onSourceClick} auditing={auditing} onAudit={onAudit} />
        )}
        {!isUser && !isStreaming && message.factCheck && (
          <div className={message.factCheck.status === 'ok' && !message.factCheck.note
            ? 'mt-2 px-1 py-1.5 text-sm leading-relaxed text-[var(--answer-muted)]'
            : 'mt-3 rounded-r-lg border-l-2 border-amber-400 bg-amber-50/60 px-3 py-2.5 text-sm leading-relaxed text-amber-900 dark:border-amber-600 dark:bg-amber-950/30 dark:text-amber-200'}>
            <p>{message.factCheck.status === 'incomplete' ? '复核未完成'
              : message.factCheck.status === 'revised' ? '复核发现待核对项，正文保留原稿'
              : aligned.citations?.length ? '正文复核未另列问题，引用仍需人工核对。'
              : '模型复核未报告问题，仍需人工核对'}</p>
            {message.factCheck.note && <p className="mt-1">{message.factCheck.note}</p>}
            {message.factCheck.issues?.length > 0 && (
              <details ref={reviewDetails} className="mt-1.5 scroll-mt-4">
                <summary className="answer-disclosure font-medium">查看全部 {message.factCheck.issues.length} 条复核意见</summary>
                <ul className="mt-1.5 space-y-2">
                  {message.factCheck.issues.map((issue, i) => (
                    <li key={i}>
                      <button type="button"
                        className="min-h-11 w-full rounded-lg border border-amber-200/80 bg-white px-3 py-2.5 text-left hover:border-amber-400 dark:border-amber-800 dark:bg-slate-900 dark:hover:border-amber-500"
                        onClick={() => onFactCheckClick(issue.quote || '', issue)}>
                        {issue.quote && <span className="mb-1.5 block border-l-2 border-amber-300 pl-2 text-slate-700 dark:text-slate-200">{issue.quote}</span>}
                        <span className="block font-medium">{issue.what}</span>
                        <span className="mt-0.5 block">{issue.action}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        {!isUser && aligned.citations && (
          <CitationsSection citations={aligned.citations} heading={message.generation ? '候选文献（编号待整理）' : '参考文献'} />
        )}
        {!isUser && message.reviewCitations && (
          <CitationsSection citations={message.reviewCitations} offset={aligned.citations?.length || 0} heading="复核补检文献" />
        )}
        {!isUser && mediaCitations.length > 0 && (
          <CitationsSection citations={mediaCitations} heading="相关图片与视频" media />
        )}

        {/* Action buttons */}
        {!isUser && !isStreaming && aligned.content && (
          <div className="mt-2 flex flex-wrap items-center gap-x-1">
            <CopyButton message={message} />
            <ExportPDFButton message={message} />
            {onRegenerate && !message.generation && (
              <button
                type="button"
                onClick={() => onRegenerate(message.id)}
                className="message-action"
                title="重新生成"
              >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5">
                  <path
                    fillRule="evenodd"
                    d="M13.836 2.477a.75.75 0 0 1 .026 1.06l-1.54 1.626a6.5 6.5 0 1 1-1.07-1.07l1.626-1.54a.75.75 0 0 1 1.06-.026ZM8 3.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Z"
                    clipRule="evenodd"
                  />
                </svg>
                重新生成
              </button>
            )}
          </div>
        )}
      </div>

      {!isUser && sourcePreview && (
        <SourcePreviewModal preview={{
          ...sourcePreview,
          citations: sourcePreview.factCheckIssue ? reviewPool : aligned.citations || [],
          evidenceChecks: message.evidenceChecks,
        }} onClose={() => setSourcePreview(null)} />
      )}
    </div>
  );
}
