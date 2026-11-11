'use client';

import { useState, useCallback } from 'react';

export interface PatientFormData {
  age: string;
  sex: string;
  surgery: string;
  diagnosis: string;
  comorbidities: string;
  medications: string;
  labs: string;
  notes: string;
}

export const EMPTY_PATIENT_FORM: PatientFormData = {
  age: '',
  sex: '',
  surgery: '',
  diagnosis: '',
  comorbidities: '',
  medications: '',
  labs: '',
  notes: '',
};

export function formatPatientForm(data: PatientFormData): string {
  const lines: string[] = [];
  if (data.age || data.sex) {
    lines.push(`患者：${data.age ? data.age + '岁' : ''}${data.sex ? ' ' + data.sex : ''}`.trim());
  }
  if (data.surgery) lines.push(`拟行手术：${data.surgery}`);
  if (data.diagnosis) lines.push(`诊断：${data.diagnosis}`);
  if (data.comorbidities) lines.push(`合并症/既往史：${data.comorbidities}`);
  if (data.medications) lines.push(`用药：${data.medications}`);
  if (data.labs) lines.push(`检验检查：${data.labs}`);
  if (data.notes) lines.push(`其他说明：${data.notes}`);
  return lines.join('\n');
}

interface PatientFormProps {
  value: PatientFormData;
  onChange: (data: PatientFormData) => void;
  disabled?: boolean;
}

export default function PatientForm({ value, onChange, disabled }: PatientFormProps) {
  const [open, setOpen] = useState(false);
  const filledCount = Object.values(value).filter((v) => v.trim()).length;

  const update = useCallback(
    (key: keyof PatientFormData, v: string) => {
      onChange({ ...value, [key]: v });
    },
    [onChange, value]
  );

  const clear = useCallback(() => onChange(EMPTY_PATIENT_FORM), [onChange]);

  return (
    <div className="mb-2 rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/60">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex flex-1 items-center gap-2 text-left text-sm text-slate-700 dark:text-slate-200"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 16 16"
            fill="currentColor"
            className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-90' : ''}`}
          >
            <path d="M6.22 4.22a.75.75 0 0 1 1.06 0l3.25 3.25a.75.75 0 0 1 0 1.06l-3.25 3.25a.75.75 0 0 1-1.06-1.06L8.94 8 6.22 5.28a.75.75 0 0 1 0-1.06Z" />
          </svg>
          <span className="shrink-0 font-medium">结构化患者信息</span>
          {filledCount > 0 ? (
            <span className="truncate text-xs text-slate-400">
              已填 {filledCount} 项
              <span className="hidden sm:inline"> · 将注入会诊 Skill</span>
            </span>
          ) : (
            <span className="hidden text-xs text-slate-400 sm:inline">可选 · 提高分级与建议准确性</span>
          )}
        </button>
        {filledCount > 0 && (
          <button
            type="button"
            onClick={clear}
            disabled={disabled}
            className="shrink-0 rounded px-2 py-0.5 text-xs text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
          >
            清空
          </button>
        )}
      </div>

      {open && (
        <div className="grid grid-cols-1 gap-2 border-t border-slate-200 px-3 py-3 sm:grid-cols-2 dark:border-slate-700">
          <Field label="年龄" value={value.age} onChange={(v) => update('age', v)} disabled={disabled} placeholder="如 68" />
          <label className="block text-xs text-slate-500">
            性别
            <select
              value={value.sex}
              onChange={(e) => update('sex', e.target.value)}
              disabled={disabled}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 outline-none focus:border-blue-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">未选择</option>
              <option value="男">男</option>
              <option value="女">女</option>
            </select>
          </label>
          <Field label="拟行手术" value={value.surgery} onChange={(v) => update('surgery', v)} disabled={disabled} placeholder="如 腹腔镜胆囊切除" className="sm:col-span-2" />
          <Field label="诊断" value={value.diagnosis} onChange={(v) => update('diagnosis', v)} disabled={disabled} placeholder="主要诊断" className="sm:col-span-2" />
          <Field label="合并症 / 既往史" value={value.comorbidities} onChange={(v) => update('comorbidities', v)} disabled={disabled} placeholder="冠心病、COPD…" className="sm:col-span-2" textarea />
          <Field label="用药" value={value.medications} onChange={(v) => update('medications', v)} disabled={disabled} placeholder="抗血小板、抗凝、降糖药…" className="sm:col-span-2" textarea />
          <Field label="检验检查要点" value={value.labs} onChange={(v) => update('labs', v)} disabled={disabled} placeholder="心超、肺功能、化验…" className="sm:col-span-2" textarea />
          <Field label="其他说明" value={value.notes} onChange={(v) => update('notes', v)} disabled={disabled} placeholder="急诊/择期、特殊要求等" className="sm:col-span-2" textarea />
        </div>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  disabled,
  placeholder,
  textarea,
  className = '',
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  placeholder?: string;
  textarea?: boolean;
  className?: string;
}) {
  const shared =
    'mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 outline-none focus:border-blue-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100';
  return (
    <label className={`block text-xs text-slate-500 ${className}`}>
      {label}
      {textarea ? (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          rows={2}
          placeholder={placeholder}
          className={`${shared} resize-y`}
        />
      ) : (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          placeholder={placeholder}
          className={shared}
        />
      )}
    </label>
  );
}
