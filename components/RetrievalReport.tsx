'use client';

import { useEffect, useRef, useState } from 'react';
import { getActiveProvider, getDeepSeekToolKey } from '@/lib/settings';
import { normalizeMetasoScopes } from '@/lib/metaso-search';
import { createTurnSearch } from '@/lib/search-client';
import { runSearchAgent } from '@/lib/run-search-agent';
import { buildAgentConversationContext, buildLiteratureFilterQuery, planningInput } from '@/lib/query-intent';
import { filterRelevantCitations } from '@/lib/relevance-filter';
import { splitEvidence } from '@/lib/message-state';
import { isPageReadNotice, retrievalNotices, sourceReport } from '@/lib/source-report';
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
  const [round, setRound] = useState(0);
  const [problem, setProblem] = useState('');
  const request = useRef<AbortController | null>(null);
  const completed = reports.filter((r) => r.status === 'done').length;
  const incomplete = reports.some((r) => r.status === 'failed' || r.status === 'partial');
  const invoked = reports.filter((r) => r.status !== 'unused').length;
  const count = reports.reduce((n, r) => n + r.count, 0);
  const pageNotices = retrievalNotices(messages[index]?.retrievalWarnings).filter(isPageReadNotice);
  const summary = !invoked ? '未调用来源'
    : !incomplete ? completed + ' 个来源完成'
    : reports.some((r) => r.status === 'done' || r.status === 'partial') ? '部分完成' : '未完成';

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
    setRound(0);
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
        onSearch(n) { if (!signal.aborted) setRound(n); },
        sources: [source], provider, executor, maxRounds: 2, signal,
      });
      signal.throwIfAborted();
      const [report] = sourceReport([source], result.toolTrace, result.citations);
      if (report.status === 'failed' || report.status === 'unused') {
        setProblem([...notices][0] || result.toolTrace.find((item) => !item.ok)?.summary || '未取得检索结果，请稍后重试。');
        return;
      }
      const relevant = filterRelevantCitations(splitEvidence(result.citations).papers,
        buildLiteratureFilterQuery(prior, [input, context].join('\n')), 8, config.sourceWeights);
      if (!relevant.length) {
        setProblem('没有找到与本轮问题匹配的文献。可在提问中写明疾病或手术名称后重试。');
        return;
      }
      const followUp = {
        partial: report.status === 'partial' || !!result.interruption,
        citations: relevant.map(({ title, link, date, journal, source }) =>
          ({ title, link, date, journal, source })),
      };
      onUpdate(reports.map((r) => r.source === source ? { ...r, followUp } : r));
    } catch {
      if (!signal.aborted) setProblem('补查未完成，请检查联网设置后重试。');
    } finally {
      if (request.current === controller || !request.current) {
        request.current = null;
        setRunning(undefined);
      }
    }
  }

  return (
    <details className="mb-3 rounded-xl border border-slate-200 bg-slate-50/80 text-sm dark:border-slate-700 dark:bg-slate-800/60">
      <summary className="cursor-pointer rounded-xl px-3 py-3 text-[13px] font-medium text-slate-700 dark:text-slate-200">
        文献检索 · {running ? `正在补查${labels[running]}${round ? ' · 第 ' + round + ' 轮' : ''}` : summary}
        <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">{count} 条候选</span>
        {pageNotices.length > 0 && (
          <span className="mt-1 block text-xs font-normal leading-5 text-amber-800 dark:text-amber-300">
            部分网页未能读取正文，相关引用请核对原文。
          </span>
        )}
      </summary>
      <div className="space-y-1 border-t border-slate-200 p-3 dark:border-slate-700">
        {pageNotices.map(text => <p key={text} className="text-xs leading-5 text-amber-800 dark:text-amber-300">{text}</p>)}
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
                <p>补查{followUp.partial ? '部分完成' : '完成'} · {followUp.citations.length} 条，未用于原回答</p>
                {followUp.citations.map((c) => /^https?:\/\//i.test(c.link) && (
                  <a key={c.link} href={c.link} rel="noopener noreferrer" target="_blank"
                    className="block py-1 text-blue-700 underline underline-offset-2 [overflow-wrap:anywhere] dark:text-blue-300">{c.title || c.link}</a>
                ))}
              </div>
            )}
          </div>
        ))}
        <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">候选条目已去重。补查只检索所选来源，最多展示 8 条，不改写回答或引用。</p>
        {running && <p role="status" className="text-xs">正在补查{labels[running]}…</p>}
        {problem && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{problem}</p>}
      </div>
    </details>
  );
}
