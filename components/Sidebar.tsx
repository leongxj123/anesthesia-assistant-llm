'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Conversation } from '@/lib/types';
import { historyGroups, PINNED_HISTORY_KEY, readPinnedIds, savePinnedIds } from '@/lib/history-view';
import PanelDialog from './PanelDialog';

interface SidebarProps {
  open: boolean;
  conversations: Conversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (ids: string[]) => void;
  onClearAll?: () => void;
  onClose: () => void;
}

export default function Sidebar(props: SidebarProps) {
  return props.open ? <HistoryPanel {...props} /> : null;
}

const action = 'inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white';

function HistoryPanel({ conversations, activeId, onSelect, onNew, onDelete, onClearAll, onClose }: SidebarProps) {
  const [drawer, setDrawer] = useState(() => typeof window !== 'undefined' && !window.matchMedia('(min-width: 1024px)').matches);
  const [pinned, setPinned] = useState(readPinnedIds);
  const [query, setQuery] = useState('');
  const [pinError, setPinError] = useState(false);
  const [batch, setBatch] = useState(false);
  const [selected, setSelected] = useState(new Set<string>());
  const closeRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const resize = () => setDrawer(!desktop.matches);
    const syncPins = (event: StorageEvent) => {
      if (event.key === PINNED_HISTORY_KEY || !event.key) setPinned(readPinnedIds());
    };
    desktop.addEventListener('change', resize);
    window.addEventListener('storage', syncPins);
    return () => {
      desktop.removeEventListener('change', resize);
      window.removeEventListener('storage', syncPins);
    };
  }, []);

  useLayoutEffect(() => {
    if (drawer) return;
    const origin = document.activeElement;
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      if (origin instanceof HTMLElement && origin.isConnected) origin.focus({ preventScroll: true });
    };
  }, [drawer]);

  const sections = useMemo(() => historyGroups(conversations, query, pinned), [conversations, query, pinned]);
  const visible = sections.flatMap((section) => section.items);
  const selectedIds = visible.filter((c) => selected.has(c.id)).map((c) => c.id);
  const allSelected = visible.length > 0 && selectedIds.length === visible.length;

  function changeQuery(value: string) {
    setQuery(value);
    setSelected(new Set());
    if (listRef.current) listRef.current.scrollTop = 0;
  }

  function togglePin(id: string) {
    const next = new Set(pinned);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPinned(next);
    setPinError(!savePinnedIds(next));
    // 分组变化会重建这一行，键盘焦点跟随移动后的按钮。
    requestAnimationFrame(() => {
      const button = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[data-pin]') ?? [])
        .find((item) => item.dataset.pin === id);
      button?.focus({ preventScroll: true });
      button?.scrollIntoView({ block: 'nearest' });
    });
  }

  function remove(ids: string[]) {
    if (!ids.length) return;
    onDelete(ids);
    setSelected(new Set());
    setBatch(false);
    if (drawer) onClose();
    else closeRef.current?.focus();
  }

  const panel = (
    <aside
      aria-label="历史对话"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          if (query && event.target === searchRef.current) changeQuery('');
          else onClose();
        }
      }}
      className="flex h-full min-h-0 w-[min(92vw,20rem)] shrink-0 flex-col border-r border-slate-200 bg-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-xl lg:w-80 lg:pt-0 lg:shadow-none dark:border-slate-700 dark:bg-slate-900"
    >
      <header className="shrink-0 px-3 pt-2">
        <div className="flex items-center gap-1">
          <h2 className="min-w-0 flex-1 pl-1 text-base font-semibold">历史对话</h2>
          <button type="button" disabled={!conversations.length && !batch}
            className="min-h-11 rounded-lg px-2 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-40 dark:text-blue-300 dark:hover:bg-blue-950"
            onClick={() => { setBatch(!batch); setSelected(new Set()); }}>
            {batch ? '取消管理' : '批量管理'}
          </button>
          <button type="button" ref={closeRef} onClick={onClose} aria-label="关闭历史对话" className={action}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="size-5"><path d="M6 6l12 12M6 18 18 6" /></svg>
          </button>
        </div>
        <div className="mt-1 flex items-center rounded-xl border border-slate-200 bg-slate-50 px-3 focus-within:border-blue-500 dark:border-slate-700 dark:bg-slate-950">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="mr-2 size-4 shrink-0 text-slate-500"><circle cx="10" cy="10" r="6.5" /><path d="m15 15 5 5" /></svg>
          <input ref={searchRef} type="search" value={query} autoComplete="off"
            aria-label="搜索历史对话" placeholder="搜索标题、对话或患者信息"
            className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-sm lg:text-sm"
            onChange={(e) => changeQuery(e.target.value)} />
        </div>
        {batch ? (
          <div className="mt-2 flex items-center justify-between gap-1">
            <button type="button" disabled={!visible.length}
              className="min-h-11 px-2 text-sm text-blue-700 disabled:opacity-50 dark:text-blue-300"
              onClick={() => setSelected(new Set(allSelected ? [] : visible.map((c) => c.id)))}>
              {allSelected ? '取消全选' : query.trim() ? '全选搜索结果' : '全选'}
            </button>
            <button type="button" disabled={!selectedIds.length} onClick={() => remove(selectedIds)}
              className="min-h-11 rounded-lg bg-red-600 px-3 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-40">
              删除 ({selectedIds.length})
            </button>
          </div>
        ) : (
          <button type="button" onClick={onNew}
            className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-medium text-white hover:bg-blue-700">
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="size-4"><path d="M10 3v14M3 10h14" /></svg>
            新对话
          </button>
        )}
        {pinError && <p role="alert" className="pt-2 text-xs text-amber-700 dark:text-amber-300">无法保存置顶设置，关闭后可能丢失。</p>}
      </header>

      <div ref={listRef} className="mt-2 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
        {!visible.length && (
          <div className="px-2 py-10 text-center text-sm text-slate-500 dark:text-slate-400" role="status">
            {query.trim() ? '未找到匹配的对话' : '暂无历史对话'}
            {query && <button type="button" className="mx-auto mt-2 block min-h-11 text-blue-600 dark:text-blue-300" onClick={() => { changeQuery(''); searchRef.current?.focus(); }}>清除搜索</button>}
          </div>
        )}
        {sections.map(({ label, items }) => (
          <section key={label} aria-label={label}>
            <h3 className="sticky top-0 z-[1] bg-white px-2 pt-3 pb-1.5 text-xs font-medium text-slate-500 dark:bg-slate-900 dark:text-slate-400">
              {label} · {items.length}
            </h3>
            <ul className="space-y-1">
              {items.map((conv) => {
                const isPinned = pinned.has(conv.id);
                const checked = selected.has(conv.id);
                const active = !batch && conv.id === activeId;
                const pinLabel = isPinned ? '取消置顶' : '置顶';
                const date = new Date(conv.updatedAt);
                return (
                  <li key={conv.id} className={`flex items-center rounded-xl ${active || (batch && checked)
                    ? 'bg-blue-50 dark:bg-blue-950/70' : 'hover:bg-slate-50 dark:hover:bg-slate-800'}`}>
                    <button type="button" title={conv.title} aria-current={active ? 'page' : undefined}
                      aria-pressed={batch ? checked : undefined}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-blue-500"
                      onClick={() => {
                        if (!batch) return onSelect(conv.id);
                        const next = new Set(selected);
                        if (checked) next.delete(conv.id);
                        else next.add(conv.id);
                        setSelected(next);
                      }}>
                      {batch && <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded border text-sm ${checked ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-400'}`}>{checked && '✓'}</span>}
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-sm font-medium ${active ? 'text-blue-800 dark:text-blue-200' : ''}`}>{conv.title}</span>
                        <span className="mt-1 flex items-center gap-1.5 whitespace-nowrap text-[11px] text-slate-500 dark:text-slate-400">
                          <span>{conv.mode === 'consultation' ? '会诊' : '问答'}</span>
                          <span>·</span><span>{conv.messages.filter((m) => m.role !== 'system').length} 条</span>
                          <span>·</span><time>{label === '今天' ? date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : date.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })}</time>
                        </span>
                      </span>
                    </button>
                    {!batch && <>
                      <button type="button" className={`${action} scroll-mt-10 ${isPinned ? 'text-blue-600 dark:text-blue-300' : ''}`}
                        title={pinLabel} aria-label={`${pinLabel} ${conv.title}`} aria-pressed={isPinned}
                        data-pin={conv.id} onClick={() => togglePin(conv.id)}>
                        <svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" fill={isPinned ? 'currentColor' : 'none'} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" className="size-[18px]">
                          <path d="M8 4h8l-1 8 3 3v1H6v-1l3-3-1-8ZM12 16v5M6 4h12" />
                        </svg>
                      </button>
                      <button type="button" className={`${action} hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950 dark:hover:text-red-300`}
                        title="删除对话" aria-label={`删除对话 ${conv.title}`} onClick={() => remove([conv.id])}>
                        <svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" className="size-[18px]">
                          <path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7" />
                        </svg>
                      </button>
                    </>}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {onClearAll && conversations.length > 0 && (
        <footer className="shrink-0 border-t border-slate-200 px-3 py-1 dark:border-slate-700">
          <button type="button" className="min-h-11 w-full rounded-lg text-sm text-slate-500 hover:bg-red-50 hover:text-red-700 dark:text-slate-400 dark:hover:bg-red-950 dark:hover:text-red-300"
            onClick={() => {
              if (!window.confirm('清空此浏览器中的全部历史对话？清空后可在当前页面短暂撤销。')) return;
              onClearAll();
              savePinnedIds(new Set());
            }}>
            清空本地历史
          </button>
        </footer>
      )}
    </aside>
  );

  return drawer ? <PanelDialog label="历史对话" onClose={onClose}>{panel}</PanelDialog> : panel;
}
