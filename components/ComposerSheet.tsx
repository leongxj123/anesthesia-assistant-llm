'use client';

import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';

/** 原生模态框负责焦点约束和 Esc。工具栏与正文分开，键盘弹起后仍可关闭。 */
export default function ComposerSheet({ title, onDismiss, children, footer }: {
  title: string;
  onDismiss: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.showModal();
    return () => { el.close(); };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onDismiss(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onDismiss(); }}
      style={{ top: 'var(--app-top, 0px)', height: 'var(--app-height, 100dvh)' }}
      className="fixed inset-x-0 bottom-auto m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-transparent p-0 text-slate-900 backdrop:bg-slate-950/45 open:flex open:items-end open:justify-center sm:open:items-center sm:open:px-4 dark:text-slate-100"
    >
      <section className="flex max-h-[96%] min-w-0 w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-h-[90%] sm:rounded-2xl dark:bg-slate-900">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 py-1 pl-5 pr-2 dark:border-slate-700">
          <h2 id={titleId} className="min-w-0 truncate font-semibold" title={title}>{title}</h2>
          <button type="button" aria-label="关闭" onClick={onDismiss}
            className="grid size-11 shrink-0 place-items-center rounded-full text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" className="size-5">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        {footer && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-3 border-t border-slate-200 px-5 pt-2 pb-[max(.75rem,env(safe-area-inset-bottom))] dark:border-slate-700">
            {footer}
          </div>
        )}
      </section>
    </dialog>
  );
}
