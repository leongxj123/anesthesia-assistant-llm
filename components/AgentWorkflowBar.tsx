'use client';

import { useEffect, useId, useRef, useState } from 'react';

export type WorkflowStepId =
  | 'planning'
  | 'searching'
  | 'filtering'
  | 'generating'
  | 'gapsearch'
  | 'factcheck';

export type WorkflowStepStatus = 'pending' | 'active' | 'done' | 'skipped' | 'warning';

export interface WorkflowStepState {
  id: WorkflowStepId;
  status: WorkflowStepStatus;
  detail?: string;
}

const STEP_LABELS: Record<WorkflowStepId, string> = {
  planning: '检索准备',
  searching: '检索文献',
  filtering: '筛选文献',
  generating: '生成回复',
  gapsearch: '补充检索',
  factcheck: '复核回复',
};

const STEP_DETAILS: Record<WorkflowStepId, string> = {
  planning: '正在分析问题，提取检索词',
  searching: '正在查询文献并汇总结果',
  filtering: '正在筛选与问题相关的文献',
  generating: '正在整理信息，撰写回复',
  gapsearch: '正在查找还需补充的依据',
  factcheck: '正在核对关键表述和数值',
};

const STEP_STATUS: Record<WorkflowStepStatus, string> = {
  pending: '待处理', active: '进行中', done: '已完成', warning: '有提示', skipped: '已跳过',
};

interface AgentWorkflowBarProps {
  steps: WorkflowStepState[];
  visible: boolean;
  running?: boolean;
}

// 仅时钟按秒渲染。后台标签页可能暂停计时器，返回时用实际经过时间校正。
function ElapsedTime({ running }: { running: boolean }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return;
    const start = performance.now();
    const tick = () => setSeconds(Math.floor((performance.now() - start) / 1000));
    const timer = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [running]);
  return (
    <span role="timer" aria-live="off" className="shrink-0 tabular-nums text-slate-600 dark:text-slate-300">
      已用 {String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}
    </span>
  );
}

function StepActivity({ steps, running }: Pick<AgentWorkflowBarProps, 'steps' | 'running'>) {
  const [expanded, setExpanded] = useState(false);
  const [slowStep, setSlowStep] = useState<WorkflowStepId>();
  const listId = useId();
  const stepList = useRef<HTMLOListElement>(null);
  const active = steps.find((step) => step.status === 'active');
  const pending = steps.find((step) => step.status === 'pending');
  const busy = running ?? Boolean(active || pending);
  const current = busy ? active : undefined;
  const stepId = current?.id;
  const interrupted = !busy && Boolean(active || pending);
  const warning = steps.find((step) => step.status === 'warning');
  const label = (step: WorkflowStepState) => steps.length === 1 && step.id === 'factcheck'
    ? '核对引用' : STEP_LABELS[step.id];
  const title = current ? label(current) : busy ? (pending ? '正在准备' : '正在收尾')
    : interrupted ? '处理未完成' : warning ? '已结束，请查看提示' : '已完成';
  const detail = current ? current.detail || STEP_DETAILS[current.id] : undefined;
  const position = current ? steps.indexOf(current) + 1 : null;

  // 窄屏展开后只滚动步骤列表，避免带动正在阅读的正文。
  useEffect(() => {
    const list = stepList.current;
    const row = list?.querySelector('[aria-current="step"]');
    if (!expanded || !list || !row) return;
    const box = list.getBoundingClientRect();
    const item = row.getBoundingClientRect();
    if (item.bottom > box.bottom) list.scrollTop += item.bottom - box.bottom;
    else if (item.top < box.top) list.scrollTop -= box.top - item.top;
  }, [expanded, stepId, detail]);

  // 连续更新的检索轮次和复核条数不会重置当前阶段的等待提示。
  useEffect(() => {
    if (!stepId) return;
    const timer = window.setTimeout(() => setSlowStep(stepId), 30_000);
    return () => window.clearTimeout(timer);
  }, [stepId]);

  return (
    <section aria-label="处理进度" className="shrink-0 border-b border-blue-100 bg-blue-50 dark:border-blue-900 dark:bg-blue-950/60">
      <div className="mx-auto max-w-3xl px-3 text-xs text-slate-700 sm:px-5 dark:text-slate-200">
        <p className="sr-only" role="status" aria-atomic="true">
          {position && `第 ${position} 步，共 ${steps.length} 步，`}{title}
        </p>
        <button type="button" aria-expanded={expanded} aria-controls={listId}
          onClick={() => setExpanded(!expanded)}
          className="block min-h-11 w-full rounded-md py-2 text-left [overflow-wrap:anywhere] [html[data-compact-height]_&]:py-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {busy && <span aria-hidden className="size-3.5 shrink-0 rounded-full border-2 border-blue-600 border-r-transparent motion-safe:animate-spin dark:border-blue-300 dark:border-r-transparent" />}
            <span className="font-semibold text-sm text-blue-900 dark:text-blue-100">{title}</span>
            {position && <span className="shrink-0 tabular-nums text-blue-700 dark:text-blue-200">第 {position}/{steps.length} 步</span>}
            <span className="ml-auto flex shrink-0 items-center gap-2">
              <ElapsedTime running={busy} />
              <span className="sr-only text-blue-700 sm:not-sr-only dark:text-blue-200">{expanded ? '收起' : '查看'}步骤</span>
              <svg aria-hidden viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7"
                className={expanded ? 'size-4 rotate-180' : 'size-4'}>
                <path d="m4 6 4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </span>
          {detail && <span className="mt-1 block leading-4">{detail}</span>}
          {stepId && slowStep === stepId && (
            <span className="mt-1 block leading-4">本步已超过 30 秒，仍在处理中。可继续等待或{steps.length === 1 && stepId === 'factcheck' ? '取消核对' : '停止生成'}。</span>
          )}
          <span aria-hidden className="mt-1.5 flex gap-1 [html[data-compact-height]_&]:hidden">
            {steps.map((step) => <span key={step.id}
              className={'h-1 flex-1 rounded-full ' + (step.status === 'warning' ? 'bg-amber-500' :
                step.status === 'done' ? 'bg-blue-600 dark:bg-blue-400' :
                busy && step.status === 'active' ? 'bg-blue-400 motion-safe:animate-pulse dark:bg-blue-300' :
                  'bg-slate-200 dark:bg-slate-700')} />)}
          </span>
        </button>
        <ol ref={stepList} id={listId} hidden={!expanded} tabIndex={0} aria-label="步骤详情"
          className="max-h-[calc(var(--app-height,100dvh)*0.32)] overflow-y-auto overscroll-contain border-t border-blue-200 py-1 outline-offset-2 [html[data-compact-height]_&]:max-h-[calc(var(--app-height,100dvh)*0.22)] dark:border-blue-800">
          {steps.map((step, i) => {
            const unfinished = interrupted && (step.status === 'pending' || step.status === 'active');
            return (
              <li key={step.id} aria-current={step === current ? 'step' : undefined}
                className="flex flex-wrap items-baseline gap-x-2 py-1 leading-5 sm:py-1.5">
                <span className={step === current ? 'font-semibold text-blue-800 dark:text-blue-200' : ''}>
                  {i + 1}. {label(step)}
                </span>
                <span className="min-w-0 flex-1 basis-24 [overflow-wrap:anywhere]">{!unfinished && step.detail}</span>
                <span className={step.status === 'warning' || unfinished ? 'text-amber-800 dark:text-amber-200' : ''}>
                  {unfinished ? '未完成' : STEP_STATUS[step.status]}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

export default function AgentWorkflowBar({ steps, visible, running }: AgentWorkflowBarProps) {
  if (!visible) return null;
  const included = steps.filter((step) => step.status !== 'skipped');
  return included.length ? <StepActivity steps={included} running={running} /> : null;
}

export function createInitialWorkflow(
  withLiterature: boolean,
  withFactCheck: boolean = true,
  /** 对无据主张补检索扩文献池（不改写正文；需联网开且开启复核） */
  withGapSearch: boolean = false,
  reuseLiterature: boolean = false
): WorkflowStepState[] {
  const lit: WorkflowStepState[] = withLiterature
    ? [
        { id: 'planning', status: 'pending' },
        { id: 'searching', status: 'pending' },
        { id: 'filtering', status: 'pending' },
      ]
    : [
        { id: 'planning', status: 'skipped' },
        { id: 'searching', status: 'skipped' },
        { id: 'filtering', status: reuseLiterature ? 'pending' : 'skipped' },
      ];

  return [
    ...lit,
    { id: 'generating', status: 'pending' },
    { id: 'gapsearch', status: withGapSearch ? 'pending' : 'skipped' },
    { id: 'factcheck', status: withFactCheck ? 'pending' : 'skipped' },
  ];
}

export function setWorkflowStep(
  steps: WorkflowStepState[],
  id: WorkflowStepId,
  status: WorkflowStepStatus,
  detail?: string
): WorkflowStepState[] {
  return steps.map((s) => {
    if (s.id !== id) {
      if (status === 'active' && s.status === 'active') {
        return { ...s, status: 'done' as const };
      }
      return s;
    }
    return { ...s, status, detail };
  });
}
