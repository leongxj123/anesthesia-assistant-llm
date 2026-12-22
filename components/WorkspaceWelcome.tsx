'use client';

import type { ChatMode } from '@/lib/types';
import { SAMPLE_CASES } from '@/lib/sample-cases';

/** 装饰线条，不使用或表示任何患者的监护数据。 */
function PulseArt() {
  return (
    <svg viewBox="0 0 380 156" fill="none" aria-hidden="true" className="pulse-art">
      <defs>
        <linearGradient id="wave-ink" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop stopColor="#4d86f7" stopOpacity="0" />
          <stop offset=".25" stopColor="#2d71fb" />
          <stop offset=".56" stopColor="#426aff" />
          <stop offset=".81" stopColor="#0fc6c3" />
          <stop offset="1" stopColor="#00b6c3" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="wave-trace" x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="#4584ff" stopOpacity="0" />
          <stop offset=".32" stopColor="#2460ea" />
          <stop offset=".64" stopColor="#3286ff" />
          <stop offset=".85" stopColor="#08bab6" />
          <stop offset="1" stopColor="#08bab6" stopOpacity="0" />
        </linearGradient>
        <pattern id="pulse-dots" width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r="1" fill="currentColor" />
        </pattern>
        <radialGradient id="pulse-fade">
          <stop stopColor="white" /><stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <mask id="pulse-halo"><ellipse cx="196" cy="76" rx="183" ry="78" fill="url(#pulse-fade)" /></mask>
      </defs>
      <path fill="url(#pulse-dots)" mask="url(#pulse-halo)" d="M1 0h377v156H1z" opacity=".36" />
      <g stroke="url(#wave-ink)" strokeWidth=".85">
        {Array.from({ length: 31 }, (_, i) => {
          const f = i / 30;
          return <path key={i} opacity={0.14 + .22 * (1 - f)}
            d={`M0 ${93 - f * 28} C64 ${87 + f * 46} 95 ${22 - f * 17} 139 ${60 + f * 33} S202 ${177 - f * 103} 244 ${94 - f * 47} S318 ${35 + f * 76} 380 ${76 - f * 19}`} />;
        })}
      </g>
      <path stroke="url(#wave-trace)" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.6"
        d="M31 83h68q6 0 10-6q10-15 19 0q4 6 11 6h19l8 12l13-69l14 102l11-45h14q8 0 16-13q12-18 23 0q7 13 17 13h82" />
      <circle cx="274" cy="83" r="9" fill="#14bdb5" opacity=".14"/>
      <circle cx="274" cy="83" r="4.3" stroke="white" strokeWidth="1.6" fill="#15b9b6"/>
    </svg>
  );
}

export function WorkspaceIntro({ mode }: { mode: ChatMode }) {
  const consult = mode === 'consultation';
  return (
    <div className="welcome-intro">
      <PulseArt />
      <div className="relative">
        <h2>{consult ? '开始一次麻醉会诊' : '有什么麻醉问题？'}</h2>
        <p>{consult ? '整理术前资料，评估围术期风险，查阅相关文献。' : '输入临床问题，查阅指南、研究和相关依据。'}</p>
      </div>
    </div>
  );
}

const samples: Record<string, { label: string; detail: string; drawing: string }> = {
  'pheo-adrenal': {
    label: '嗜铬细胞瘤', detail: '肾上腺切除术前准备',
    drawing: 'M19 14C18 8 12 6 8 9c-4 3-5 11-4 16 1 6 5 10 10 8 4-2 4-7 1-10-2-3-1-5 2-6zM25 14c1-6 7-8 11-5 4 3 5 11 4 16-1 6-5 10-10 8-4-2-4-7-1-10 2-3 1-5-2-6zM15 20c4 0 5 3 5 7v10m9-17c-4 0-5 3-5 7v10M9 5l5-2 5 4M35 5l-5-2-5 4',
  },
  'copd-asthma': {
    label: 'COPD 合并疑似哮喘', detail: '肺叶切除与肺功能评估',
    drawing: 'M19 13c-1-4-4-3-7 0C7 18 3 27 4 35c1 4 4 4 8 2l6-3q2-1 2-5V18m5-5c1-4 4-3 7 0 5 5 9 14 8 22-1 4-4 4-8 2l-6-3q-2-1-2-5V18M20 4v10c0 3-4 6-9 9m13-19v10c0 3 4 6 9 9m-19-2-1 7m17-7 1 7M20 7h4m-4 4h4',
  },
  'af-anticoag': {
    label: '房颤抗凝桥接', detail: '髋关节置换与抗凝管理',
    drawing: 'M7 23C-2 10 13 1 22 14 31 1 46 10 37 23M10 28l12 11 12-11M3 24h10l4-7 6 13 5-11 3 5h10',
  },
};

export default function WorkspaceWelcome({ onSample }: { onSample: (content: string) => void }) {
  return (
    <section aria-labelledby="sample-title" className="welcome-samples">
      <div className="sample-heading">
        <h3 id="sample-title">试用示例病例</h3>
        <span>已脱敏</span>
      </div>
      <div className="sample-grid">
        {SAMPLE_CASES.map(({ title, id, content, summary }) => {
          const card = samples[id];
          return (
            <button key={id} type="button" className="sample-case" data-case={id}
              aria-label={title} title={title} onClick={() => onSample(content)}>
              <span className="sample-icon" aria-hidden="true">
                <svg viewBox="0 0 44 44" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d={card?.drawing} />
                </svg>
              </span>
              <span className="sample-caption"><strong>{card?.label || title}</strong><span>{card?.detail || summary}</span></span>
              <svg aria-hidden="true" className="sample-arrow" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 15 15 5M6 5h9v9"/>
              </svg>
            </button>
          );
        })}
      </div>
    </section>
  );
}
