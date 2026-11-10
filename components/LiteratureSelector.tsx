'use client';

import { useState, useRef, useEffect } from 'react';
import { LiteratureConfig, LiteratureSource } from '@/lib/types';

interface LiteratureSelectorProps {
  config: LiteratureConfig;
  onChange: (config: LiteratureConfig) => void;
}

const SOURCE_INFO: Record<LiteratureSource, { label: string; desc: string; color: string; bgColor: string }> = {
  deepseek: {
    label: 'DeepSeek 联网',
    desc: '官方网页搜索，指南/新闻时效',
    color: 'text-emerald-700 dark:text-emerald-300',
    bgColor: 'bg-emerald-50 border-emerald-200 dark:bg-emerald-900/30 dark:border-emerald-700',
  },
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

const SOURCE_ORDER: LiteratureSource[] = ['deepseek', 'metaso', 'pubmed'];

export default function LiteratureSelector({ config, onChange }: LiteratureSelectorProps) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const isEnabled = config.enabled;
  const activeSources = config.sources.length > 0 ? config.sources : (['deepseek', 'metaso', 'pubmed'] as LiteratureSource[]);

  const toggleSource = (src: LiteratureSource) => {
    const current = new Set(config.sources);
    if (current.has(src)) {
      current.delete(src);
      if (current.size === 0) return;
    } else {
      current.add(src);
    }
    onChange({ ...config, sources: Array.from(current) as LiteratureSource[] });
  };

  const toggleEnabled = () => {
    onChange({ ...config, enabled: !config.enabled });
  };

  const summaryLabel = isEnabled
    ? activeSources.length >= 3
      ? '联网:开'
      : `联网:${activeSources.map((s) => SOURCE_INFO[s]?.label.replace('DeepSeek ', '').replace('学术', '')).join('+')}`
    : '联网:关';

  return (
    <div ref={panelRef} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
          isEnabled
            ? 'bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-900/40 dark:text-blue-300 dark:hover:bg-blue-900/60'
            : 'bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700'
        }`}
        title="联网检索（可开关）"
      >
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5">
          <path fillRule="evenodd" d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1ZM2.5 8a5.5 5.5 0 1 1 11 0 5.5 5.5 0 0 1-11 0Z" clipRule="evenodd" />
          <path d="M8 3.5a.75.75 0 0 1 .75.75v3.19l1.78 1.78a.75.75 0 1 1-1.06 1.06l-2-2A.75.75 0 0 1 7.25 7.5v-3.25A.75.75 0 0 1 8 3.5Z" />
        </svg>
        <span className="hidden sm:inline">{summaryLabel}</span>
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`}>
          <path fillRule="evenodd" d="M4.22 6.22a.75.75 0 0 1 1.06 0L8 8.94l2.72-2.72a.75.75 0 1 1 1.06 1.06l-3.25 3.25a.75.75 0 0 1-1.06 0L4.22 7.28a.75.75 0 0 1 0-1.06Z" clipRule="evenodd" />
        </svg>
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-1.5 w-[calc(100vw-2rem)] max-w-72 rounded-xl border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-slate-900 sm:w-72">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">联网检索</span>
            <button
              onClick={toggleEnabled}
              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                isEnabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-600'
              }`}
              title={isEnabled ? '点击关闭联网检索' : '点击开启联网检索'}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
                  isEnabled ? 'translate-x-[18px]' : 'translate-x-[3px]'
                }`}
              />
            </button>
          </div>

          <p className="mb-2 text-[10px] text-slate-500 dark:text-slate-400">
            默认开启。关闭后仅基于对话上下文与专科 Skill 回答，适合多轮追问；开启后本轮会先检索再生成。切入会诊模式时会自动打开。
          </p>

          <div className={`space-y-2 ${!isEnabled ? 'pointer-events-none opacity-45' : ''}`}>
            <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
              选择检索源
            </p>
            {SOURCE_ORDER.map((src) => {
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
                  <div className="min-w-0 flex-1">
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
