'use client';

import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';

/** 原生模态框负责焦点约束和 Esc。尺寸跟随软键盘上方的可视区域。 */
export default function PanelDialog({ label, onClose, anchor, children }: {
  label: string;
  onClose: () => void;
  anchor?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);

  useLayoutEffect(() => {
    const dialog = ref.current!;
    const origin = anchor?.current ?? document.activeElement;
    const viewport = window.visualViewport;
    const fit = () => {
      const height = viewport?.height ?? window.innerHeight;
      const top = viewport?.offsetTop ?? 0;
      dialog.style.top = `${top}px`;
      dialog.style.height = `${height}px`;
      const rect = anchor?.current?.getBoundingClientRect();
      if (!rect) return;
      const bottom = Math.max(12, Math.min(Math.max(12, height - 240), height + top - rect.top + 8));
      const right = Math.max(12, Math.min(window.innerWidth - 396, window.innerWidth - rect.right));
      dialog.style.setProperty('--panel-bottom', `${bottom}px`);
      dialog.style.setProperty('--panel-right', `${right}px`);
    };
    fit();
    dialog.showModal();
    window.addEventListener('resize', fit);
    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);
    return () => {
      window.removeEventListener('resize', fit);
      viewport?.removeEventListener('resize', fit);
      viewport?.removeEventListener('scroll', fit);
      dialog.close();
      if (origin instanceof HTMLElement && origin.isConnected) origin.focus({ preventScroll: true });
    };
  }, [anchor]);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={`fixed inset-x-0 bottom-auto m-0 h-dvh max-h-none w-full max-w-none overflow-hidden border-0 bg-transparent p-0 text-slate-800 backdrop:bg-slate-950/35 dark:text-slate-100 ${anchor ? 'md:backdrop:bg-slate-950/10' : ''}`}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onPointerDown={(event) => { pressedOutside.current = event.target === event.currentTarget; }}
      onClick={(event) => {
        if (pressedOutside.current && event.target === event.currentTarget) onClose();
        pressedOutside.current = false;
      }}
    >
      {children}
    </dialog>
  );
}
