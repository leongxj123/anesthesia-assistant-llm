'use client';

import { useState } from 'react';
import ComposerSheet from './ComposerSheet';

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

export function formatPatientForm(value: PatientFormData): string {
  const data = { ...value };
  for (const key of Object.keys(data) as Array<keyof PatientFormData>) {
    data[key] = typeof value[key] === 'string' ? value[key].trim() : '';
  }
  const lines: string[] = [];
  if (data.age || data.sex) {
    lines.push(`患者：${data.age ? data.age + (/^\d+(\.\d+)?$/.test(data.age) ? '岁' : '') : ''}${data.sex ? ' ' + data.sex : ''}`.trim());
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
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

const fields = [
  ['surgery', '拟行手术', '如 腹腔镜胆囊切除'],
  ['diagnosis', '诊断', '主要诊断'],
  ['comorbidities', '合并症 / 既往史', '如 冠心病、慢阻肺'],
  ['medications', '用药', '如 抗血小板、抗凝或降糖药'],
  ['labs', '检验检查要点', '如 心超、肺功能、化验结果'],
  ['notes', '其他说明', '急诊或择期、特殊要求等'],
] as const;

const fieldClass = 'mt-1.5 block min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base leading-6 text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 disabled:opacity-70 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100';

export default function PatientForm({ value, onChange, disabled, open, onOpenChange }: PatientFormProps) {
  const [localOpen, setLocalOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const expanded = open ?? localOpen;
  const count = Object.values(value).filter((v) => typeof v === 'string' && v.trim()).length;
  function toggle(next: boolean) {
    setConfirmClear(false);
    if (open == null) setLocalOpen(next);
    onOpenChange?.(next);
  }
  function update(key: keyof PatientFormData, text: string) {
    setConfirmClear(false);
    onChange({ ...value, [key]: text });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => toggle(true)}
        aria-haspopup="dialog"
        aria-expanded={expanded}
        aria-label={count ? `患者资料，已填 ${count} 项` : '填写患者资料'}
        className={`inline-flex min-h-11 min-w-0 shrink-0 items-center gap-1.5 rounded-xl px-2 text-sm font-medium transition-colors ${
          count
            ? 'bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300'
            : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
        }`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" className="size-[18px]">
          <rect x="4" y="4.5" width="16" height="17" rx="3" />
          <rect x="8" y="2.5" width="8" height="4" rx="1.5" className="fill-white dark:fill-slate-900" />
          <path strokeLinecap="round" d="M8 11h8m-8 4h5" />
        </svg>
        患者资料
        {count > 0 ? (
          <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-blue-600 px-1.5 text-xs leading-5 text-white">{count}</span>
        ) : (
          <svg className="size-3.5" fill="none" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M3 8h10M8 3v10" /></svg>
        )}
      </button>
      {expanded && (
        <ComposerSheet title="患者资料" onDismiss={() => toggle(false)} footer={
          <>
            {!disabled && count > 0 && (
              <button type="button" className="mr-auto min-h-11 rounded-lg px-1.5 text-sm font-medium text-red-600 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950"
                onClick={() => {
                  if (!confirmClear) return setConfirmClear(true);
                  onChange(EMPTY_PATIENT_FORM);
                  setConfirmClear(false);
                }}>
                {confirmClear ? '确认清空资料' : '清空资料'}
              </button>
            )}
            <button type="button" onClick={() => toggle(false)} className="min-h-11 rounded-xl bg-blue-600 px-6 text-sm font-medium text-white hover:bg-blue-700">
              {disabled ? '关闭' : '完成'}
            </button>
          </>
        }>
          <p className="mb-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {disabled ? '生成中，暂时无法修改。' : '各项均可选，填写后可直接发送。'}
            资料仅关联当前会话，回答与检索会用到这些信息，请先脱敏。
          </p>
          <div className="grid grid-cols-2 gap-3 text-sm font-medium text-slate-700 dark:text-slate-300">
            <label>年龄（岁）
              <input value={value.age} inputMode="decimal" autoComplete="off" placeholder="如 68"
                onChange={(e) => update('age', e.target.value)} disabled={disabled} className={fieldClass} />
            </label>
            <label>性别
              <select value={value.sex} onChange={(e) => update('sex', e.target.value)}
                disabled={disabled} className={fieldClass}>
                <option value="">未选择</option>
                <option value="男">男</option>
                <option value="女">女</option>
              </select>
            </label>
            {fields.map(([key, label, placeholder]) => {
              const props = {
                value: value[key], disabled, placeholder, autoComplete: 'off', className: fieldClass,
                onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => update(key, e.target.value),
              };
              return (
                <label key={key} className="col-span-2">
                  {label}
                  {key === 'surgery' || key === 'diagnosis'
                    ? <input {...props} />
                    : <textarea {...props} rows={2} className={fieldClass + ' resize-y'} />}
                </label>
              );
            })}
          </div>
        </ComposerSheet>
      )}
    </>
  );
}
