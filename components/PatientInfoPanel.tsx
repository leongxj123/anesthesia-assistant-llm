'use client';

import { useState } from 'react';

interface PatientInfoPanelProps {
  patientInfo: string;
  onClear: () => void;
}

export default function PatientInfoPanel({ patientInfo, onClear }: PatientInfoPanelProps) {
  const [expanded, setExpanded] = useState(false);

  if (!patientInfo) return null;

  const summary =
    patientInfo.length > 80 ? patientInfo.slice(0, 80) + '...' : patientInfo;

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 text-sm">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button
          onClick={() => setExpanded((v) => !v)}
          className="flex flex-1 items-center gap-2 text-left text-slate-700"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 16 16"
            fill="currentColor"
            className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
              expanded ? 'rotate-90' : ''
            }`}
          >
            <path d="M6.22 4.22a.75.75 0 0 1 1.06 0l3.25 3.25a.75.75 0 0 1 0 1.06l-3.25 3.25a.75.75 0 0 1-1.06-1.06L8.94 8 6.22 5.28a.75.75 0 0 1 0-1.06Z" />
          </svg>
          <span className="font-medium text-slate-500">患者信息</span>
          {!expanded && (
            <span className="truncate text-slate-400">{summary}</span>
          )}
        </button>
        <button
          onClick={onClear}
          className="shrink-0 rounded px-2 py-0.5 text-xs text-red-500 transition-colors hover:bg-red-50 hover:text-red-600"
        >
          清除
        </button>
      </div>
      {expanded && (
        <div className="border-t border-slate-200 px-3 py-2 whitespace-pre-wrap text-slate-600">
          {patientInfo}
        </div>
      )}
    </div>
  );
}
