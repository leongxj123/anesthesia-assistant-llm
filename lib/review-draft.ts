import type { ApiMessage, ChatMessage, Citation, MessageFactCheckMeta } from './types';
import { appendCitationsPreserveOrder, dedupeCitationsByUrl } from './citation-quality';
import {
  prepareFactCheckView,
  buildFactCheckMessages,
  buildGapExtractMessages,
  buildGapSearchAgentInput,
  parseFactCheckResponse,
  parseGapSearchResponse,
} from './reply-fact-check';
import { sanitizeCitationMarkers } from './citation-utils';

type ReviewOptions = {
  draft: ChatMessage;
  patientInfo: string;
  userQuestion: string;
  signal: AbortSignal;
  verify: (messages: ApiMessage[]) => Promise<string>;
  forReview?: (citations: Citation[]) => Citation[];
  supplement?: (input: string, terms: string[]) => Promise<{ papers: Citation[]; media: Citation[] }>;
  onScan: (detail: string, done: boolean, failed?: boolean) => void;
  onReview: (draft: ChatMessage) => void;
};

/** 复核用的补充条目紧接正文编号，永远不对已经展示的正文重新编号。 */
export async function reviewDraft(options: ReviewOptions): Promise<ChatMessage> {
  const { draft, patientInfo, userQuestion, signal, verify, supplement, onScan, onReview } = options;
  const initial = draft.citations || [];
  let pool = initial;
  let media = draft.mediaCitations;
  let scanWarning: string | undefined;
  if (supplement) {
    try {
      const raw = await verify(buildGapExtractMessages({
        draft: draft.content, patientInfo, existingCitations: options.forReview?.(initial) || initial,
      }));
      signal.throwIfAborted();
      const { valid, queries, gaps } = parseGapSearchResponse(raw);
      if (!valid) throw new Error('Incomplete gap scan');
      if (queries.length) {
        onScan(`补检索 ${queries.length} 条`, false);
        const input = buildGapSearchAgentInput({ gaps, queries, caseHint: userQuestion });
        const next = await supplement(input, queries);
        signal.throwIfAborted();
        pool = appendCitationsPreserveOrder(initial, next.papers, 16);
        media = dedupeCitationsByUrl([...(media || []), ...next.media]);
        const count = pool.length - initial.length;
        onScan(`新增 ${count} 篇`, true, !count);
        if (!count) scanWarning = '补检未找到新的相关文献。';
      } else {
        onScan('未发现检索缺口', true);
      }
    } catch {
      signal.throwIfAborted();
      scanWarning = '证据缺口扫描或补检未完成。';
      onScan('补检未完成', true, true);
    }
  }

  const extra = pool.slice(initial.length);
  const withEvidence: ChatMessage = {
    ...draft,
    citations: initial.length ? pool.slice(0, initial.length) : undefined,
    reviewCitations: extra.length ? extra : undefined,
    mediaCitations: media?.length ? media : undefined,
  };
  signal.throwIfAborted();
  onReview(withEvidence);
  const incomplete: MessageFactCheckMeta = {
    status: 'incomplete', issues: [],
    note: (scanWarning || '') + '未获得有效的复核结果，请人工核对正文及引用。',
  };
  try {
    const raw = await verify(buildFactCheckMessages({
      draft: draft.content, patientInfo, userQuestion, citations: options.forReview?.(pool) || pool,
      didGapSearch: extra.length > 0,
    }));
    signal.throwIfAborted();
    const parsed = parseFactCheckResponse(raw, draft.content);
    if (parsed.status === 'incomplete') return { ...withEvidence, factCheck: incomplete };
    const checkedText = (text: string) => text.replace(/\[参考文献\s*([^\]]*)\]/g,
      (ref) => sanitizeCitationMarkers(ref, pool.length) || '（引用编号无法核实）');
    const issues = parsed.issues.map((issue) => ({
      quote: issue.quote,
      what: checkedText(issue.what),
      action: checkedText(issue.action),
    }));
    return prepareFactCheckView({
      ...withEvidence,
      factCheck: { status: scanWarning && parsed.status === 'ok' ? 'incomplete' : parsed.status, issues, note: scanWarning },
    });
  } catch {
    signal.throwIfAborted();
    return { ...withEvidence, factCheck: incomplete };
  }
}
