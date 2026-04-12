'use client';

import { useState, useRef, useEffect } from 'react';
import { LiteratureConfig, LiteratureSource } from '@/lib/types';

interface LiteratureSelectorProps {
  config: LiteratureConfig;
  onChange: (config: LiteratureConfig) => void;
  forcedOn?: boolean; // consultation mode forces literature search on
}

const SOURCE_INFO: Record<LiteratureSource, { label: string; desc: string; color: string; bgColor: string }> = {
  metaso: {
    label: '秘塔学术',
    desc: '中文医学文献，指南解读',
    color: 'text-purple-700 dark:text-purple-300',
    bgColor: 'bg-purple-50 border-purple-200 dark:bg-purple-900/30 dark:border-purple-700',
  },
  pubmed: {
    label: 'PubMed',
    desc: '国际医学文献数据库',
    color: 'text-blue-700 dark:text-blue-300',
    bgColor: 'bg-blue-50 border-blue-200 dark:bg-blue-900/30 dark:border-blue-700',
  },
};

export default function LiteratureSelector({ config, onChange, forcedOn }: LiteratureSelectorProps) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const isEnabled = forcedOn || config.enabled;
  const activeSources = config.sources;

  const toggleSource = (src: LiteratureSource) => {
    const current = new Set(config.sources);
    if (current.has(src)) {
      current.delete(src);
      // Must have at least one source if enabled
      if (current.size === 0) return;
    } else {
      current.add(src);
    }
    onChange({ ...config, sources: Array.from(current) });
  };

  const toggleEnabled = () => {
    if (forcedOn) return; // Can't disable in consultation mode
    onChange({ ...config, enabled: !config.enabled });
  };

  const sourceCount = activeSources.length;
  const summaryLabel = isEnabled
    ? sourceCount === 2
      ? '文献:全部'
      : `文献:${SOURCE_INFO[activeSources[0]]?.label || ''}`
    : '文献:关';

  return (
    <div ref={panelRef} className="relative">
      {/* Main button */}
      <button
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
          isEnabled
            ? 'bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-900/40 dark:text-blue-300 dark:hover:bg-blue-900/60'
            : 'bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700'
        }`}
      >
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5">
          <path d="M2 4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4Zm4.5 2a.75.75 0 0 0-1.5 0v4a.75.75 0 0 0 1.5 0V6Zm3 0a.75.75 0 0 0-1.5 0v4a.75.75 0 0 0 1.5 0V6Z" />
        </svg>
        <span className="hidden sm:inline">{summaryLabel}</span>
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`}>
          <path fillRule="evenodd" d="M4.22 6.22a.75.75 0 0 1 1.06 0L8 8.94l2.72-2.72a.75.75 0 1 1 1.06 1.06l-3.25 3.25a.75.75 0 0 1-1.06 0L4.22 7.28a.75.75 0 0 1 0-1.06Z" clipRule="evenodd" />
        </svg>
      </button>

      {/* Dropdown panel */}
      {open && (
        <div className="absolute right-0 top-full z-50 mt-1.5 w-[calc(100vw-2rem)] max-w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-slate-900 sm:w-64">
          {/* Enable/disable toggle */}
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">文献检索</span>
            <button
              onClick={toggleEnabled}
              disabled={forcedOn}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                forcedOn ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
              } ${isEnabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-600'}`}
              title={forcedOn ? '会诊模式下文献检索默认开启' : ''}
            >
              <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${isEnabled ? 'translate-x-[18px]' : 'translate-x-[3px]'}`} />
            </button>
          </div>

          {forcedOn && (
            <p className="mb-2 text-[10px] text-amber-600 dark:text-amber-400">
              会诊模式下文献检索默认开启，不可关闭
            </p>
          )}

          {/* Source checkboxes */}
          <div className="space-y-2">
            <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">选择文献数据库</p>
            {(Object.keys(SOURCE_INFO) as LiteratureSource[]).map((src) => {
              const info = SOURCE_INFO[src];
              const checked = activeSources.includes(src);
              return (
                <label
                  key={src}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 transition-colors ${
                    checked ? info.bgColor : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSource(src)}
                    className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <div className="flex-1 min-w-0">
                    <div className={`text-xs font-semibold ${checked ? info.color : 'text-slate-600 dark:text-slate-300'}`}>
                      {info.label}
                    </div>
                    <div className="text-[10px] text-slate-400 dark:text-slate-500">{info.desc}</div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
