'use client';

import { useEffect, useRef, useState } from 'react';
import { getActiveProvider, getDeepSeekToolKey } from '@/lib/settings';
import { normalizeMetasoScopes } from '@/lib/metaso-search';
import { createTurnSearch } from '@/lib/search-client';
import { runSearchAgent } from '@/lib/run-search-agent';
import { SearchToolError } from '@/lib/agent-tools';
import { buildAgentConversationContext, buildLiteratureFilterQuery, planningInput } from '@/lib/query-intent';
import { filterRelevantCitations } from '@/lib/relevance-filter';
import { splitEvidence } from '@/lib/message-state';
import { retrievalFeedback, sourceReport } from '@/lib/source-report';
import type { AppSettings, ChatMessage, LiteratureConfig, LiteratureSource, SourceReport } from '@/lib/types';

const labels = { metaso: '秘塔', pubmed: 'PubMed', deepseek: 'DeepSeek' };
const statuses = { done: '完成', failed: '未成功', partial: '部分完成', unused: '未调用' };

type Props = {
  reports: SourceReport[];
  settings: AppSettings;
  config: LiteratureConfig;
  messages: ChatMessage[];
  index: number;
  disabled: boolean;
  onUpdate: (items: SourceReport[]) => void;
};

export default function RetrievalReport({ reports, settings, config, messages, index, disabled, onUpdate }: Props) {
  const [running, setRunning] = useState<LiteratureSource>();
  const [progress, setProgress] = useState('');
  const [problem, setProblem] = useState('');
  const request = useRef<AbortController | null>(null);
  const incomplete = reports.some((r) => r.status === 'failed' || r.status === 'partial');
  const count = reports.reduce((n, r) => n + r.count, 0);
  const message = messages[index];
  const { hint, details, unavailable } = retrievalFeedback(message);
  const summary = !count ? (incomplete || reports.every(r => r.status === 'unused') ? '检索未完成' : '未找到可用文献')
    : message.retrievalFallbackReason ? '已按医学主题检索'
    : incomplete ? '部分完成' : '已检索';

  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, [disabled, config, settings]);

  async function retry(source: LiteratureSource) {
    if (disabled || request.current || !config.enabled || !config.sources.includes(source)) return;
    const question = messages[index - 1];
    if (question?.role !== 'user') return;
    const controller = new AbortController();
    const signal = controller.signal;
    request.current = controller;
    setRunning(source);
    setProgress('正在准备');
    setProblem('');
    const provider = getActiveProvider(settings);
    const notices = new Set<string>();
    try {
      const executor = createTurnSearch({
        signal, apiKey: getDeepSeekToolKey(provider), metasoKey: settings.metasoApiKey,
        scopes: normalizeMetasoScopes(config.metasoScopes ?? settings.metasoScopes),
        notice: (msg) => notices.add(msg),
      });
      const prior = messages.slice(0, index - 1).filter(m => !m.generation);
      const context = messages[index]?.searchContext || '';
      const input = planningInput(question.content);
      // 回到当轮的检索背景，避免误用后续修改的患者表单。
      const result = await runSearchAgent({
        userInput: input,
        conversationContext: [context, buildAgentConversationContext(prior, 2550)].filter(Boolean).join('\n\n'),
        onReconnect() { if (!signal.aborted) setProgress('正在重新连接'); },
        onSearch(n, _channels, fallback) {
          if (!signal.aborted) setProgress(fallback ? '按医学主题检索' : `第 ${n} 轮`);
        },
        sources: [source], provider, executor, maxRounds: 2, signal,
      });
      signal.throwIfAborted();
      const [report] = sourceReport([source], result.toolTrace, result.citations);
      if (report.status === 'failed' || report.status === 'unused') {
        setProblem([...notices][0] || result.toolTrace.find((item) => !item.ok)?.summary ||
          result.interruption || '未取得检索结果，请稍后重试。');
        return;
      }
      const relevant = filterRelevantCitations(splitEvidence(result.citations).papers,
        buildLiteratureFilterQuery(prior, [input, context].join('\n')), 8, config.sourceWeights);
      if (!relevant.length) {
        setProblem(result.interruption || '没有找到与本轮问题匹配的文献。可在提问中写明疾病或手术名称后重试。');
        return;
      }
      const followUp = {
        partial: report.status === 'partial' || !!result.interruption,
        fallbackReason: result.fallbackReason,
        citations: relevant.map(({ title, link, date, journal, source }) =>
          ({ title, link, date, journal, source })),
      };
      onUpdate(reports.map((r) => r.source === source ? { ...r, followUp } : r));
    } catch (err) {
      if (!signal.aborted) setProblem(err instanceof SearchToolError ? err.message : '补查未完成，请检查联网设置后重试。');
    } finally {
      if (request.current === controller || !request.current) {
        request.current = null;
        setRunning(undefined);
      }
    }
  }

  return (
    <details className="group/retrieval mb-3 min-w-0 rounded-xl border border-slate-200 bg-white text-sm [overflow-wrap:anywhere] dark:border-slate-700 dark:bg-slate-900">
      <summary className="cursor-pointer list-none rounded-xl px-3 py-2.5 hover:bg-slate-50 sm:px-4 dark:hover:bg-slate-800/60 [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-300">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 6c-2-1.8-6-2.5-10-1v14c4-1.5 8-.8 10 1 2-1.8 6-2.5 10-1V5c-4-1.5-8-.8-10 1Zm0 0v14" />
            </svg>
          </span>
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <span className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">文献检索</span>
            {count > 0 && <span className="whitespace-nowrap text-xs tabular-nums text-slate-500 dark:text-slate-400">{count} 条候选</span>}
            <span className="basis-full text-xs leading-5 text-slate-600 sm:ml-auto sm:basis-auto dark:text-slate-300" role="status">
              {running ? `正在补查${labels[running]} · ${progress}` : problem ? '补查未完成' : summary}
            </span>
          </span>
          <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"
            className="size-4 shrink-0 text-slate-500 group-open/retrieval:rotate-180 dark:text-slate-400">
            <path d="m4 6 4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        {hint && (
          <span className={`mt-2 block text-[13px] leading-5 text-amber-900 dark:text-amber-200 ${unavailable ? 'rounded-lg bg-amber-50 px-2.5 py-2 font-medium dark:bg-amber-950/50' : ''}`}>{hint}</span>
        )}
      </summary>
      <div className="space-y-1 border-t border-slate-200 px-3 pb-3 pt-1 sm:px-4 dark:border-slate-700">
        {details.map(text => <p key={text} className="pt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">{text}</p>)}
        {reports.map(({ source, status, count, followUp }) => (
          <div key={source}>
            <div className="flex min-h-10 flex-wrap items-center gap-x-2 text-[13px]">
              <span className="font-medium">{labels[source]}</span>
              <span className={status === 'partial' || status === 'failed' ? 'text-amber-700 dark:text-amber-300' : 'text-slate-600 dark:text-slate-300'}>
                {statuses[status]}{status === 'done' || status === 'partial' ? ' · ' + count + ' 条' : ''}
              </span>
              {running === source
                  ? <button type="button" className="ml-auto min-h-11 px-1 text-blue-600 dark:text-blue-300" onClick={() => request.current?.abort()}>取消补查</button>
                  : <button type="button" disabled={disabled || !!running || !config.enabled || !config.sources.includes(source)}
                      aria-label={labels[source] + (followUp ? '再次补查' : '单独补查')}
                      onClick={() => retry(source)} className="ml-auto min-h-11 px-1 font-medium text-blue-700 disabled:text-slate-400 dark:text-blue-300 dark:disabled:text-slate-500">
                      {config.enabled && config.sources.includes(source) ? (followUp ? '再次补查' : '单独补查') : '来源已关闭'}
                    </button>
              }
            </div>
            {followUp && (
              <div className="mb-2 border-l-2 border-blue-300 pl-3 text-xs leading-6">
                <p>{followUp.fallbackReason ? '按医学主题补查' : '补查'}{followUp.partial ? '部分完成' : '完成'} · {followUp.citations.length} 条，未用于原回答</p>
                {followUp.fallbackReason && <p className="text-slate-500 dark:text-slate-400">{followUp.fallbackReason}</p>}
                {followUp.citations.map((c) => /^https?:\/\//i.test(c.link) && (
                  <a key={c.link} href={c.link} rel="noopener noreferrer" target="_blank"
                    className="block py-1 text-blue-700 underline underline-offset-2 [overflow-wrap:anywhere] dark:text-blue-300">{c.title || c.link}</a>
                ))}
              </div>
            )}
          </div>
        ))}
        <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">候选条目已去重。补查只检索所选来源，最多展示 8 条，不改写回答或引用。</p>
        {problem && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{problem}</p>}
      </div>
    </details>
  );
}
