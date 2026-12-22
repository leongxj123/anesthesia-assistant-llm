'use client';

import { useState } from 'react';
import { isDraftAttachment, isUsable, type Attachment } from '@/lib/composer';
import { scanTargets } from '@/lib/file-extract';
import ComposerSheet from './ComposerSheet';

interface AttachmentTrayProps {
  files: Attachment[];
  busy: boolean;
  limitNotice: string;
  onAcknowledgeLimit: () => void;
  onAcknowledgeFile: (id: string) => void;
  onRetry: (id: string) => void;
  onScan: (id: string) => void;
  onCancelScan: (id: string) => void;
  scanProgress: { id: string; page: number } | null;
  onRemove: (id: string) => void;
  onClear: () => void;
}

function statusText(file: Attachment) {
  if (file.scan && file.status === 'error') return Object.keys(file.scan.results).length ? '扫描页待重试' : '可识读扫描页';
  switch (file.status) {
    case 'error': return '读取失败';
    case 'review': return file.acknowledged ? '已核对 · 图片识读' : '扫描页待核对';
    case 'partial': return file.acknowledged ? '已核对 · 部分' : '部分未读';
    case 'extracting': return '读取中…';
    case 'ready': return '可用';
  }
}

export default function AttachmentTray({
  files, busy, limitNotice, onAcknowledgeLimit, onAcknowledgeFile, onRetry, onRemove, onClear,
  onScan, onCancelScan, scanProgress,
}: AttachmentTrayProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const active = files.find((file) => file.id === selected);
  const scanning = scanProgress && scanProgress.id === selected;
  const pages = active?.scan ? scanTargets(active.scan) : [];
  const needsAttention = files.filter((file) => !isUsable(file) && file.status !== 'extracting');
  const reading = files.filter((file) => file.status === 'extracting').length;
  if (!files.length && !limitNotice) return null;

  return (
    <div className="min-w-0">
      {limitNotice && (
        <div role="alert" className="mb-1 flex items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          {limitNotice}
          <button type="button" className="min-h-11 shrink-0 font-medium underline" onClick={onAcknowledgeLimit}>知道了</button>
        </div>
      )}
      {files.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-2 text-xs">
            <div aria-live="polite" className="min-w-0 text-slate-600 dark:text-slate-300">
              {scanProgress ? '正在识读扫描页…' : `${files.length} 个附件`}{reading ? ` · ${reading} 个读取中` : ''}
              {needsAttention.length > 0 && (
                <button type="button" onClick={() => setSelected(needsAttention[0].id)} className="ml-2 min-h-11 font-medium text-amber-800 underline underline-offset-2 dark:text-amber-300">
                  {needsAttention.length} 个待处理
                </button>
              )}
            </div>
            <button type="button" onClick={onClear} className="min-h-11 shrink-0 px-1.5 text-slate-600 hover:text-red-600 dark:text-slate-300">
              全部清除
            </button>
          </div>
          <ul aria-label="已选附件，可横向滑动" className="flex gap-2 overflow-x-auto overscroll-x-contain pb-1">
            {files.map((file) => {
              const attention = !isUsable(file) && file.status !== 'extracting';
              return (
                <li key={file.id} className={`flex w-48 shrink-0 items-center rounded-xl border pl-2 ${
                  attention
                    ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100'
                    : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}>
                  <button type="button" aria-haspopup="dialog" aria-label={`查看 ${file.name}，${statusText(file)}`}
                    onClick={() => setSelected(file.id)}
                    className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-lg text-left">
                    {file.preview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={file.preview} alt="" className="size-9 shrink-0 rounded-lg object-cover" />
                    ) : (
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white text-[11px] font-semibold uppercase text-slate-600 dark:bg-slate-700 dark:text-slate-200">
                        {file.name.split('.').at(-1)?.slice(0, 4)}
                      </span>
                    )}
                    <span className="min-w-0 text-xs">
                      <span className="block truncate font-medium" title={file.name}>{file.name}</span>
                      <span className="mt-0.5 block truncate">{scanProgress?.id === file.id ? '正在识读扫描页…' : statusText(file)}</span>
                    </span>
                  </button>
                  <button type="button" onClick={() => onRemove(file.id)} aria-label={`移除 ${file.name}`}
                    className="grid size-11 shrink-0 place-items-center rounded-xl hover:bg-red-100 hover:text-red-700 dark:hover:bg-red-950 dark:hover:text-red-200">
                    <svg aria-hidden="true" className="size-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7">
                      <path d="m3 3 10 10M3 13 13 3" />
                    </svg>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {active && (
        <ComposerSheet title={active.name} onDismiss={() => setSelected(null)} footer={
          <>
            <button type="button"
              onClick={() => { setSelected(null); onRemove(active.id); }}
              className="mr-auto min-h-11 rounded-lg px-1.5 text-sm font-medium text-red-600 dark:text-red-300">移除</button>
            {active.status === 'error' && active.retryable && (
              <button type="button" disabled={busy}
                onClick={() => { setSelected(null); onRetry(active.id); }}
                className="min-h-11 rounded-xl bg-blue-600 px-4 text-sm font-medium text-white disabled:opacity-50">
                {busy ? '请等待读取完成' : '重试读取'}
              </button>
            )}
            {scanning && (
              <button type="button" onClick={() => onCancelScan(active.id)}
                className="min-h-11 rounded-xl bg-slate-700 px-4 text-sm font-medium text-white">取消识读</button>
            )}
            {!scanning && isDraftAttachment(active) && !isUsable(active) && (
              <button type="button" onClick={() => { onAcknowledgeFile(active.id); setSelected(null); }}
                className="min-h-11 rounded-xl bg-blue-600 px-4 text-sm font-medium text-white">采用已读内容</button>
            )}
            {!scanning && isUsable(active) && (
              <button type="button" onClick={() => setSelected(null)} className="min-h-11 px-3 text-sm font-medium text-blue-700 dark:text-blue-300">完成</button>
            )}
          </>
        }>
          <p className="mb-3 break-all text-sm text-slate-600 dark:text-slate-300">{active.name} · {statusText(active)}</p>
          {active.note && (
            <p role="status" className="mb-3 rounded-xl bg-amber-50 p-3 text-sm leading-relaxed text-amber-900 dark:bg-amber-950 dark:text-amber-100">
              {active.note}
              {active.status === 'error' && ' 请处理或移除此附件后再发送。'}
            </p>
          )}
          {scanning ? (
            <p role="status" className="mb-3 rounded-xl bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-950 dark:text-blue-100">
              {scanProgress.page ? `正在识读第 ${scanProgress.page} 页…` : '正在准备扫描页…'} 取消后保留已经识读的文字。
            </p>
          ) : pages.length > 0 && (
            <div className="mb-3 rounded-xl border border-blue-200 p-3 text-sm leading-relaxed dark:border-blue-800">
              <p>点击后，仅将第 {pages.join('、')} 页的图片发给当前配置的视觉模型识读，可能消耗额度。请先确认页面已脱敏。</p>
              <button type="button" onClick={() => onScan(active.id)} disabled={busy}
                className="mt-2 min-h-11 rounded-xl bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">识读扫描页</button>
            </div>
          )}
          {active.preview && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={active.preview} alt={active.name} className="mb-3 block h-auto w-full rounded-xl" />
          )}
          {isDraftAttachment(active) && (
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{active.content}</p>
          )}
        </ComposerSheet>
      )}
    </div>
  );
}
