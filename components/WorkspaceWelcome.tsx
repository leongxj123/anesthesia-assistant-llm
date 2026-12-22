'use client';

import type { ChatMode } from '@/lib/types';
import { SAMPLE_CASES } from '@/lib/sample-cases';
import BrandMark from './BrandMark';
import { WorkspaceIcon } from './WorkspaceHeader';

export default function WorkspaceWelcome({ mode, onStart, onUpload, onSample }: {
  mode: ChatMode;
  onStart: () => void;
  onUpload: () => void;
  onSample: (content: string) => void;
}) {
  const consult = mode === 'consultation';
  return (
    <div className="workspace-welcome flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-5 sm:py-10">
      <section className="mx-auto my-auto w-full max-w-[34rem]">
        <div className="text-center">
          <BrandMark className="welcome-mark mx-auto mb-4 size-12 rounded-2xl shadow-md shadow-blue-600/15 sm:size-14" iconClassName="size-7" />
          <h2 className="text-[22px] font-semibold tracking-tight text-slate-900 sm:text-3xl dark:text-white">{consult ? '麻醉会诊助手' : '麻醉问答助手'}</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600 sm:text-base dark:text-slate-300">
            {consult ? '填写患者信息或上传报告，整理会诊意见' : '提出麻醉相关问题，查阅文献与证据'}
          </p>
        </div>
        <div className="welcome-actions mt-6 grid grid-cols-2 gap-2 sm:mt-8 sm:gap-3">
          <button type="button" onClick={onStart} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-blue-600 px-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-blue-700 sm:min-h-16 sm:text-base">
            <WorkspaceIcon name={consult ? 'form' : 'ask'} />{consult ? '填写患者信息' : '输入问题'}
          </button>
          <button type="button" onClick={onUpload} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-2 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:border-blue-300 hover:text-blue-700 sm:text-base dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
            <WorkspaceIcon name="upload" />上传报告
          </button>
        </div>
        <details className="group mt-3 rounded-2xl border border-slate-200 bg-white text-sm shadow-sm dark:border-slate-700 dark:bg-slate-900">
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 rounded-2xl px-4 text-slate-700 marker:hidden dark:text-slate-200">
            <span className="text-blue-600 dark:text-blue-400"><WorkspaceIcon name="sample" /></span>
            <span className="font-medium">试用示例病例</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">已脱敏</span>
            <span className="ml-auto transition-transform group-open:rotate-180"><WorkspaceIcon name="arrow" /></span>
          </summary>
          <div className="space-y-1 border-t border-slate-100 p-2 dark:border-slate-800">
            {SAMPLE_CASES.map((item) => (
              <button key={item.id} type="button" onClick={() => onSample(item.content)}
                className="block min-h-11 w-full rounded-xl px-3 py-2 text-left hover:bg-blue-50 hover:text-blue-700 dark:hover:bg-slate-800 dark:hover:text-blue-300">
                {item.title}
              </button>
            ))}
          </div>
        </details>
        <p className="mt-4 text-center text-xs leading-5 text-slate-500 dark:text-slate-400">资料请先脱敏，生成内容需由专业医师核对</p>
      </section>
    </div>
  );
}
