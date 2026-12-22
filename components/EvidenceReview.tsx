'use client';

import { evidenceBasisLabels, evidenceLabels } from '@/lib/evidence-labels';
import { summarizeEvidence } from '@/lib/evidence-summary';
import {
  classifySourceMarker, displayEvidenceStatus, evidenceTone, type SourceMarkerClickHandler,
} from '@/lib/source-markers';
import type { ChatMessage, Citation, EvidenceCheck } from '@/lib/types';

function pageUrl(citation: Citation, check: EvidenceCheck) {
  if (check.basis !== 'pdf' || !check.quote?.trim() || !check.page || !Number.isSafeInteger(check.page)
      || check.page < 1 || citation.pdfStatus === 'mismatch') return;
  try {
    const url = new URL(citation.pdfUrl || citation.link);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return;
    url.hash = 'page=' + check.page;
    return url.href;
  } catch {
    return;
  }
}

function StatusLabel({ check }: { check: EvidenceCheck }) {
  const status = displayEvidenceStatus(check);
  return (
    <span className={`inline-block rounded-md border px-1.5 py-0.5 text-xs font-medium ${evidenceTone[status]}`}>
      {evidenceLabels[status]}
    </span>
  );
}

export function EvidencePassage({ citation, check, showClaim }: {
  citation: Citation;
  check: EvidenceCheck;
  showClaim: boolean;
}) {
  const url = pageUrl(citation, check);
  return (
    <div className="mt-3 space-y-2 border-t border-slate-200 pt-3 text-sm leading-relaxed [overflow-wrap:anywhere] dark:border-slate-700">
      {showClaim && <p className="whitespace-pre-wrap font-medium">{check.claim}</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusLabel check={check} />
        <span className="text-xs text-slate-600 dark:text-slate-300">
          {evidenceBasisLabels[check.basis]}{check.section && ` · ${check.section}`}
        </span>
      </div>
      <p>{check.reason}</p>
      {check.quote && check.basis !== 'none' && (
        <blockquote className="whitespace-pre-wrap rounded-r-lg border-l-2 border-teal-500 bg-slate-50 px-3 py-2.5 leading-7 dark:border-teal-400 dark:bg-slate-800">
          {check.quote}
        </blockquote>
      )}
      {url && (
        <a href={url} target="_blank" rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-blue-700 hover:underline dark:text-blue-300">
          打开原文第 {check.page} 页 <span aria-hidden="true">↗</span>
        </a>
      )}
    </div>
  );
}

export function EvidenceReview({ message, onOpen, auditing, onAudit }: {
  message: ChatMessage;
  onOpen: SourceMarkerClickHandler;
  auditing?: boolean;
  onAudit?: (id: string) => void;
}) {
  const checks = message.evidenceChecks || [];
  const notices = message.evidenceNotices || [];
  const hasCitations = !!message.citations?.length;
  if (!hasCitations && !checks.length && !notices.length) return null;
  const { entries, summary, topics } = summarizeEvidence(checks);
  return (
    <section aria-label="引用核对" className="mt-5 rounded-xl border border-[var(--answer-line)] px-3 pt-1 pb-2 text-sm leading-relaxed sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h3 className="flex items-center gap-2 py-2 font-semibold text-[var(--answer-title)]">
          <svg aria-hidden="true" className="size-[18px] text-teal-700 dark:text-teal-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 20H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v3M7 8h7M7 12h2" />
            <circle cx="16" cy="15.5" r="4" />
            <path d="m19 18.5 3 3" />
          </svg>
          引用核对
        </h3>
        {onAudit && hasCitations && (
          <button type="button" onClick={() => onAudit(message.id)}
            className="min-h-11 rounded-lg px-1.5 text-sm font-medium text-[var(--answer-link)] hover:underline hover:underline-offset-4">
            {auditing ? '取消核对' : checks.length ? '重新核对' : '核对引用'}
          </button>
        )}
      </div>
      <div role="status" className="space-y-1 pb-1 text-slate-700 dark:text-slate-200">
        {auditing && <p>正在核对引用{checks.length ? '，下方保留上次结果' : ''}…</p>}
        {!auditing && !checks.length && hasCitations && <p>尚未逐条核对。文献编号仅标明引用来源，核对会联网读取材料并调用模型。</p>}
        {summary && !auditing && <p className={topics.length ? 'font-medium text-amber-900 dark:text-amber-200' : ''}>{summary}</p>}
        {notices.map((notice, i) => (
          <p key={i} className="text-amber-900 dark:text-amber-200">{notice}</p>
        ))}
      </div>
      {checks.length > 0 && (
        <details className="mt-1 border-t border-[var(--answer-line)]">
          <summary className="answer-disclosure font-medium text-[var(--answer-link)]">
            查看 {checks.length} 处引用及依据
          </summary>
          <p className="mb-2 text-xs leading-relaxed text-[var(--answer-muted)]">
            同一句话的引用合并展示，重要提示排在前面。正文中带问号的文献仍需核实。点击文献可查看引句和适用条件。
          </p>
          <ol className="divide-y divide-[var(--answer-line)]">
            {entries.map(({ claim, items }, i) => (
              <li key={i} className="space-y-2 py-3 [overflow-wrap:anywhere]">
                <p className="font-medium text-[var(--answer-title)]">{claim || '未能定位正文表述'}</p>
                {items.map((check, j) => (
                  <button key={j} type="button"
                    className="block w-full rounded-lg bg-slate-50 px-2.5 py-2.5 text-left hover:bg-blue-50 dark:bg-slate-800 dark:hover:bg-slate-700"
                    onClick={() => onOpen({
                      ...classifySourceMarker('[参考文献 ' + check.ref + ']'), contextHint: check.claim,
                    })}>
                    <span className="flex flex-wrap items-center gap-1.5">
                      <StatusLabel check={check} />
                      <span className="ml-auto text-xs font-medium text-[var(--answer-link)]">文献 {check.ref} ›</span>
                    </span>
                    <span className="mt-1 block text-slate-600 dark:text-slate-300">{check.reason}</span>
                  </button>
                ))}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
