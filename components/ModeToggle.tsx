'use client';

import { ChatMode } from '@/lib/types';

interface ModeToggleProps {
  mode: ChatMode;
  onChange: (mode: ChatMode) => void;
  /** 窄屏用短文案，避免顶栏换行 */
  compact?: boolean;
  disabled?: boolean;
}

const modes: { key: ChatMode; label: string; shortLabel: string }[] = [
  { key: 'consultation', label: '会诊模式', shortLabel: '会诊' },
  { key: 'freeChat', label: '问答模式', shortLabel: '问答' },
];

export default function ModeToggle({ mode, onChange, compact, disabled }: ModeToggleProps) {
  return (
    <div className="inline-flex rounded-full border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-600 dark:bg-slate-800">
      {modes.map(({ key, label, shortLabel }) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          disabled={disabled}
          aria-label={label}
          className={`min-h-11 rounded-full font-medium transition-colors ${
            compact ? 'px-3 text-sm' : 'px-3 text-sm sm:px-5'
          } ${
            mode === key
              ? 'bg-white text-blue-700 shadow-sm dark:bg-slate-700 dark:text-blue-400'
              : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
          aria-pressed={mode === key}
          title={label}
        >
          {compact ? shortLabel : <><span className="sm:hidden">{shortLabel}</span><span className="hidden sm:inline">{label}</span></>}
        </button>
      ))}
    </div>
  );
}
