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
    <span className={`inline-block rounded border px-1.5 py-0.5 text-xs font-semibold ${evidenceTone[status]}`}>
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
    <div className="mt-3 space-y-1.5 border-t border-slate-200 pt-3 text-sm leading-relaxed dark:border-slate-700">
      {showClaim && <p className="whitespace-pre-wrap font-medium">{check.claim}</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusLabel check={check} />
        <span className="text-xs text-slate-600 dark:text-slate-300">
          {evidenceBasisLabels[check.basis]}{check.section && ` · ${check.section}`}
        </span>
      </div>
      <p>{check.reason}</p>
      {check.quote && check.basis !== 'none' && (
        <blockquote className="whitespace-pre-wrap rounded-r-md border-l-2 border-slate-400 bg-slate-50 p-2.5 dark:bg-slate-800">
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
    <section aria-label="引用核对" className="mt-3 rounded-lg border border-slate-200 px-3 py-1.5 text-sm leading-relaxed dark:border-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h3 className="py-1.5 font-semibold">引用核对</h3>
        {onAudit && hasCitations && (
          <button type="button" onClick={() => onAudit(message.id)}
            className="min-h-11 rounded-md px-1.5 text-sm font-medium text-blue-700 hover:underline dark:text-blue-300">
            {auditing ? '取消核对' : checks.length ? '重新核对' : '核对引用'}
          </button>
        )}
      </div>
      <div role="status" className="space-y-1 text-slate-700 dark:text-slate-200">
        {auditing && <p>正在核对引用{checks.length ? '，下方保留上次结果' : ''}…</p>}
        {!auditing && !checks.length && hasCitations && <p>尚未逐条核对。文献编号仅标明引用来源，核对会联网读取材料并调用模型。</p>}
        {summary && !auditing && <p className={topics.length ? 'font-medium text-amber-900 dark:text-amber-200' : ''}>{summary}</p>}
        {notices.map((notice, i) => (
          <p key={i} className="text-amber-900 dark:text-amber-200">{notice}</p>
        ))}
      </div>
      {checks.length > 0 && (
        <details>
          <summary className="min-h-11 cursor-pointer py-2.5 font-medium text-blue-700 dark:text-blue-300">
            查看 {checks.length} 处引用及依据
          </summary>
          <p className="mb-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            同一句话的引用合并展示，重要提示排在前面。正文中带问号的文献仍需核实。点击文献可查看引句和适用条件。
          </p>
          <ol className="divide-y divide-slate-200 dark:divide-slate-700">
            {entries.map(({ claim, items }, i) => (
              <li key={i} className="space-y-1 py-3 [overflow-wrap:anywhere]">
                <p className="px-1 font-medium">{claim || '未能定位正文表述'}</p>
                {items.map((check, j) => (
                  <button key={j} type="button"
                    className="block w-full rounded-md px-1 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800"
                    onClick={() => onOpen({
                      ...classifySourceMarker('[参考文献 ' + check.ref + ']'), contextHint: check.claim,
                    })}>
                    <span className="flex flex-wrap items-center gap-1.5">
                      <StatusLabel check={check} />
                      <span className="ml-auto text-xs font-medium text-blue-700 dark:text-blue-300">文献 {check.ref} ›</span>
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
