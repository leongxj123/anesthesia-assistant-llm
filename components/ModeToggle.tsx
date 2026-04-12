'use client';

import { ChatMode } from '@/lib/types';

interface ModeToggleProps {
  mode: ChatMode;
  onChange: (mode: ChatMode) => void;
}

const modes: { key: ChatMode; label: string }[] = [
  { key: 'consultation', label: '会诊模式' },
  { key: 'freeChat', label: '问答模式' },
];

export default function ModeToggle({ mode, onChange }: ModeToggleProps) {
  return (
    <div className="inline-flex rounded-full border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-600 dark:bg-slate-800">
      {modes.map(({ key, label }) => (
        <button
          key={key}
          onClick={() => onChange(key)}
          className={`rounded-full px-4 py-1.5 text-xs font-medium transition-all ${
            mode === key
              ? 'bg-white text-blue-700 shadow-sm dark:bg-slate-700 dark:text-blue-400'
              : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
