'use client';

import { useRef, useState } from 'react';
import type { LiteratureConfig, LiteratureSource, MetasoScope } from '@/lib/types';
import { DEFAULT_SOURCE_WEIGHTS, normalizeSourceWeights } from '@/lib/source-weights';
import { ALL_METASO_SCOPES, METASO_SCOPE_INFO, normalizeMetasoScopes } from '@/lib/metaso-search';
import PanelDialog from './PanelDialog';

interface LiteratureSelectorProps {
  config: LiteratureConfig;
  onChange: (config: LiteratureConfig) => void;
}

const SOURCES: { id: LiteratureSource; name: string; description: string }[] = [
  { id: 'metaso', name: '秘塔检索', description: '按下方范围检索中文资料' },
  { id: 'pubmed', name: 'PubMed', description: '国际生物医学文献' },
  { id: 'deepseek', name: 'DeepSeek 联网', description: '搜索公开网页、指南和近期资讯' },
];

export default function LiteratureSelector({ config, onChange }: LiteratureSelectorProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const weights = normalizeSourceWeights(config.sourceWeights);
  const scopes = normalizeMetasoScopes(config.metasoScopes);
  const enabled = config.enabled;
  const sources = config.sources.length ? config.sources : SOURCES.map((src) => src.id);

  function toggleSource(source: LiteratureSource) {
    const selected = new Set(sources);
    if (!selected.delete(source)) selected.add(source);
    if (selected.size) onChange({ ...config, sources: [...selected] });
  }

  function toggleScope(scope: MetasoScope) {
    const selected = new Set(scopes);
    if (!selected.delete(scope)) selected.add(scope);
    if (selected.size) onChange({ ...config, metasoScopes: ALL_METASO_SCOPES.filter((s) => selected.has(s)) });
  }

  function setWeight(source: LiteratureSource, value: number) {
    onChange({ ...config, sourceWeights: normalizeSourceWeights({ ...weights, [source]: value }) });
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        data-enabled={enabled}
        aria-haspopup="dialog"
        aria-label={`联网检索${enabled ? '已开启' : '已关闭'}，已选 ${sources.length} 个来源`}
        title={enabled ? SOURCES.filter((s) => sources.includes(s.id)).map((s) => s.name).join('、') : '联网检索已关闭'}
        className={`source-trigger inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 text-xs font-semibold transition-colors ${enabled
          ? 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200'
          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}
      >
        <svg aria-hidden="true" className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18" />
        </svg>
        <span className="source-caption">联网{enabled && <span>检索</span>}</span>
        <span className={`source-count rounded-md px-1.5 py-0.5 text-[11px] tabular-nums ${enabled ? 'bg-blue-100 dark:bg-blue-900' : 'bg-slate-200 dark:bg-slate-700'}`}>
          {enabled ? sources.length : '关'}
        </span>
      </button>

      {open && (
        <PanelDialog label="联网检索" anchor={trigger} onClose={() => setOpen(false)}>
          <section className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[94%] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl md:inset-x-auto md:right-[var(--panel-right)] md:bottom-[var(--panel-bottom)] md:max-h-[calc(100%-var(--panel-bottom)-12px)] md:w-96 md:rounded-2xl dark:border-slate-700 dark:bg-slate-900">
            <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-2 dark:border-slate-700">
              <div>
                <h2 className="font-semibold">联网检索</h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {enabled ? `已选 ${sources.length} 个检索来源` : '已关闭，保留当前选择'}
                </p>
              </div>
              <button type="button" role="switch" aria-label="联网检索" aria-checked={enabled}
                className="inline-flex min-h-11 items-center gap-2 text-sm font-medium"
                onClick={() => onChange({ ...config, enabled: !enabled })}>
                {enabled ? '已开启' : '已关闭'}
                <span className={`flex h-7 w-12 items-center rounded-full transition-colors ${enabled ? 'bg-blue-600' : 'bg-slate-400 dark:bg-slate-600'}`}>
                  <span className={`size-5 rounded-full bg-white shadow-sm transition-transform ${enabled ? 'translate-x-6' : 'translate-x-1'}`} />
                </span>
              </button>
            </header>

            <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-3">
              <fieldset disabled={!enabled} className="min-w-0 space-y-2 disabled:opacity-60">
                <div className="flex min-h-11 items-center justify-between gap-2">
                  <span className="text-sm font-medium">检索来源与权重</span>
                  <button type="button" onClick={() => onChange({ ...config, sourceWeights: { ...DEFAULT_SOURCE_WEIGHTS } })}
                    className="min-h-11 text-xs font-medium text-blue-700 hover:underline dark:text-blue-300">恢复默认权重</button>
                </div>
                <p className="!mt-0 pb-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
                  至少选择一个来源。相关度接近时，优先使用权重较高的结果。
                </p>
                {SOURCES.map(({ id, name, description }) => {
                  const checked = sources.includes(id);
                  const last = checked && sources.length === 1;
                  return (
                    <div key={id} className={`rounded-xl border px-3 py-2 ${checked
                      ? 'border-blue-200 bg-blue-50/50 dark:border-blue-800 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-700'}`}>
                      <label className="flex min-h-11 cursor-pointer items-center gap-3">
                        <input type="checkbox" checked={checked} disabled={last}
                          onChange={() => toggleSource(id)} aria-label={name}
                          className="size-[18px] shrink-0 accent-blue-600" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold">{name}</span>
                          <span className="block text-xs text-slate-500 dark:text-slate-400">{description}</span>
                        </span>
                        {last && <span className="text-xs text-blue-700 dark:text-blue-300">至少一项</span>}
                      </label>
                      <div className="mt-1 flex items-center gap-3">
                        <span className="text-xs text-slate-600 dark:text-slate-300">权重</span>
                        <input type="range" min={1} max={10} step={1} value={weights[id]} disabled={!checked}
                          aria-label={`${name}权重`} onChange={(e) => setWeight(id, Number(e.target.value))}
                          className="h-10 min-w-0 flex-1 accent-blue-600 disabled:opacity-40" />
                        <select value={weights[id]} disabled={!checked} aria-label={`${name}权重数值`}
                          onChange={(e) => setWeight(id, Number(e.target.value))}
                          className="h-10 w-16 rounded-lg border border-slate-200 bg-white pl-2 text-base tabular-nums disabled:opacity-50 md:text-sm dark:border-slate-600 dark:bg-slate-800">
                          {Array.from({ length: 10 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                        </select>
                      </div>
                      {id === 'metaso' && checked && (
                        <div className="mt-2 border-t border-blue-100 pt-2 dark:border-blue-900">
                          <p className="text-xs text-slate-600 dark:text-slate-300">秘塔范围 · 至少选择一项</p>
                          <div className="mt-2 grid grid-cols-2 gap-2">
                            {ALL_METASO_SCOPES.map((scope) => {
                              const on = scopes.includes(scope);
                              const info = METASO_SCOPE_INFO[scope];
                              return (
                                <label key={scope} title={info.desc}
                                  className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-2 text-sm ${on
                                    ? 'border-blue-300 bg-white text-blue-800 dark:border-blue-700 dark:bg-blue-950 dark:text-blue-200'
                                    : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'}`}>
                                  <input type="checkbox" checked={on} disabled={on && scopes.length === 1}
                                    onChange={() => toggleScope(scope)} className="size-4 accent-blue-600" />
                                  {info.label}
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </fieldset>
            </div>

            <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 px-4 pt-2 pb-[max(.5rem,env(safe-area-inset-bottom))] md:pb-2 dark:border-slate-700">
              <span className="text-xs text-slate-500 dark:text-slate-400">更改将用于下次发送</span>
              <button type="button" onClick={() => setOpen(false)} className="min-h-11 rounded-xl bg-blue-600 px-6 text-sm font-medium text-white hover:bg-blue-700">
                完成
              </button>
            </footer>
          </section>
        </PanelDialog>
      )}
    </>
  );
}
