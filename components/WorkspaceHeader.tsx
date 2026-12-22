'use client';

import { useEffect, useRef, useState } from 'react';
import type { ChatMode } from '@/lib/types';
import ModeToggle from './ModeToggle';
import BrandMark from './BrandMark';

export function WorkspaceIcon({ name }: { name: 'history' | 'new' | 'more' | 'form' | 'upload' | 'sample' | 'ask' | 'arrow' }) {
  const paths = {
    history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2',
    new: 'M12 5v14M5 12h14',
    more: 'M5 12h.1M12 12h.1M19 12h.1',
    form: 'M9 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M9 3h6v4H9zM8 12h8M8 16h5',
    upload: 'M12 16V3M7 8l5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
    sample: 'M5 3h12a2 2 0 0 1 2 2v16l-7-4-7 4zM9 8h6M9 12h4',
    ask: 'M4 4h16v13H9l-5 4zM8 9h8M8 13h4',
    arrow: 'M6 9l6 6 6-6',
  };
  return <svg className="size-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={name === 'more' ? 3.5 : 1.8} aria-hidden><path d={paths[name]} /></svg>;
}

type Props = {
  sidebarOpen: boolean;
  toggleSidebar: () => void;
  newChat: () => void;
  mode: ChatMode;
  changeMode: (next: ChatMode) => void;
  dark: boolean;
  toggleTheme: () => void;
  streaming: boolean;
  hasMessages: boolean;
  exportText: () => void;
  print: () => void;
};

export default function WorkspaceHeader(props: Props) {
  const [open, setOpen] = useState(false);
  const more = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const about = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (!more.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('focusin', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('focusin', close);
    };
  }, [open]);
  const tools = 'flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800';
  const action = 'flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-xl px-2 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800';
  return (
    <header className="workspace-header relative z-20 flex shrink-0 items-center justify-between gap-1 border-b border-slate-200/80 bg-white px-1.5 py-1 sm:px-4 sm:py-2 dark:border-slate-800 dark:bg-slate-900">
      <div className="header-start flex flex-1 items-center gap-3">
        <button type="button" onClick={props.toggleSidebar} aria-expanded={props.sidebarOpen} aria-label="历史对话" title="历史对话" className={action}>
          <WorkspaceIcon name="history" /><span className="hidden min-[950px]:inline">历史记录</span>
        </button>
        <div className="brand-lockup order-first hidden items-center gap-2.5 md:flex">
          <BrandMark />
          <h1 className="text-base font-semibold tracking-tight">麻醉会诊助手</h1>
        </div>
      </div>
      <ModeToggle mode={props.mode} onChange={props.changeMode} disabled={props.streaming} />
      <div className="flex flex-1 items-center justify-end gap-0.5">
        <button type="button" onClick={props.newChat} className={`new-conversation ${action}`} aria-label="新建对话" title="新建对话">
          <WorkspaceIcon name="new" /><span className="hidden sm:inline">新对话</span>
        </button>
        <div className="relative" ref={more} onKeyDown={(e) => {
          if (e.key === 'Escape') { setOpen(false); trigger.current?.focus(); }
        }}>
          <button ref={trigger} type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="更多操作" title="更多操作" className={action}>
            <WorkspaceIcon name="more" />
          </button>
          {open && (
            <div className="absolute right-0 top-full mt-1 max-h-[calc(var(--app-height,100dvh)-5rem)] w-48 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900" onClick={() => setOpen(false)}>
              <a href="/settings" className={tools}>设置</a>
              <button type="button" className={tools} onClick={props.toggleTheme}>{props.dark ? '浅色模式' : '深色模式'}</button>
              {props.hasMessages && <>
                <button type="button" className={tools} disabled={props.streaming} onClick={props.exportText}>导出 Markdown</button>
                <button type="button" className={tools} disabled={props.streaming} onClick={props.print}>打印或另存为 PDF</button>
              </>}
              <button type="button" className={tools} onClick={() => about.current?.showModal()}>关于会诊助手</button>
            </div>
          )}
        </div>
      </div>
      <dialog ref={about} onClose={() => trigger.current?.focus()} className="fixed inset-0 m-auto max-h-[80dvh] w-[min(90vw,25rem)] rounded-2xl bg-white p-6 text-slate-800 shadow-xl backdrop:bg-slate-950/40 dark:bg-slate-900 dark:text-slate-100" aria-labelledby="about-title">
        <h2 id="about-title" className="mb-3 text-lg font-semibold">麻醉会诊助手</h2>
        <p className="text-sm leading-7">会诊模式按结构化模板整理意见，问答模式适合查阅资料和追问。助手按需调用 DeepSeek、秘塔和 PubMed，筛选文献后生成回答，并可独立复核。</p>
        <p className="mt-3 text-sm leading-7">请先移除可识别个人身份的信息。发送的资料由配置的模型处理。历史记录保存在此浏览器，未发送的草稿只保留在当前页面。</p>
        <form method="dialog" className="mt-4 text-right"><button className="min-h-11 rounded-xl bg-blue-600 px-5 text-sm text-white">关闭</button></form>
      </dialog>
    </header>
  );
}
