'use client';

export type WorkflowStepId =
  | 'planning'
  | 'searching'
  | 'filtering'
  | 'generating'
  | 'gapsearch'
  | 'factcheck';

export type WorkflowStepStatus = 'pending' | 'active' | 'done' | 'skipped';

export interface WorkflowStepState {
  id: WorkflowStepId;
  status: WorkflowStepStatus;
  detail?: string;
}

const STEP_LABELS: Record<WorkflowStepId, string> = {
  planning: 'Tool规划',
  searching: 'Tool调用',
  filtering: '证据过滤',
  generating: '写正文依据',
  gapsearch: '缺口补检索',
  factcheck: '划线复核',
};

interface AgentWorkflowBarProps {
  steps: WorkflowStepState[];
  visible: boolean;
}

export default function AgentWorkflowBar({ steps, visible }: AgentWorkflowBarProps) {
  if (!visible || steps.length === 0) return null;

  return (
    <div className="border-b border-blue-100 bg-gradient-to-r from-blue-50 to-slate-50 px-3 py-2.5 dark:border-blue-900/50 dark:from-blue-950/40 dark:to-slate-900">
      <div className="mx-auto flex max-w-3xl flex-col gap-2">
        <div className="flex items-center gap-2 text-xs font-medium text-blue-700 dark:text-blue-300">
          <span className="inline-flex h-5 items-center rounded bg-blue-600/10 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300">
            Agent
          </span>
          <span>会诊智能体工作流</span>
        </div>
        <ol className="flex flex-wrap items-center gap-1.5 sm:gap-0">
          {steps.map((step, index) => {
            const isActive = step.status === 'active';
            const isDone = step.status === 'done';
            const isSkipped = step.status === 'skipped';
            return (
              <li key={step.id} className="flex items-center">
                <div
                  className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-all ${
                    isActive
                      ? 'border-blue-400 bg-white text-blue-700 shadow-sm dark:border-blue-500 dark:bg-slate-800 dark:text-blue-300'
                      : isDone
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : isSkipped
                          ? 'border-slate-200 bg-slate-100 text-slate-400 line-through dark:border-slate-700 dark:bg-slate-800 dark:text-slate-500'
                          : 'border-slate-200 bg-white/60 text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-500'
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold ${
                      isActive
                        ? 'bg-blue-600 text-white'
                        : isDone
                          ? 'bg-emerald-500 text-white'
                          : 'bg-slate-200 text-slate-500 dark:bg-slate-700'
                    }`}
                  >
                    {isDone ? (
                      '✓'
                    ) : isActive ? (
                      <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
                    ) : (
                      index + 1
                    )}
                  </span>
                  <span className="font-medium">{STEP_LABELS[step.id]}</span>
                  {step.detail && isActive && (
                    <span className="hidden max-w-[140px] truncate text-[10px] opacity-80 sm:inline">
                      {step.detail}
                    </span>
                  )}
                </div>
                {index < steps.length - 1 && (
                  <span className="mx-1 hidden text-slate-300 sm:inline dark:text-slate-600">→</span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

export function createInitialWorkflow(
  withLiterature: boolean,
  withFactCheck: boolean = true,
  /** 对无据主张补检索扩文献池（不改写正文；需联网开且开启复核） */
  withGapSearch: boolean = false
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
        { id: 'filtering', status: 'skipped' },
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
