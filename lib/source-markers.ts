import {
  createElement,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';

export type SourceMarkerKind = 'ref' | 'skill' | 'expert' | 'guide' | 'other';

export interface SourceMarkerInfo {
  kind: SourceMarkerKind;
  /** 完整原文，含方括号 */
  full: string;
  /** 徽标短文案 */
  label: string;
}

/** 匹配 [参考文献 …] 与 [来源: …] / [来源：…] */
export const SOURCE_MARKER_RE =
  /\[(?:参考文献\s*[^\]]+|来源\s*[:：][^\]]+)\]/g;

export function classifySourceMarker(full: string): SourceMarkerInfo {
  const inner = full.replace(/^\[|\]$/g, '').trim();

  if (/^参考文献/.test(inner)) {
    const nums = inner.replace(/^参考文献\s*/, '').trim();
    return {
      kind: 'ref',
      full,
      label: nums ? `文献 ${nums}` : '文献',
    };
  }

  const src = inner.replace(/^来源\s*[:：]\s*/, '').trim();
  if (/Skill|内置知识/i.test(src)) {
    return { kind: 'skill', full, label: 'Skill 内置' };
  }
  if (/专家经验|临床共识|临床实践|证据不足/.test(src)) {
    const short = /证据不足/.test(src) ? '专家经验·证据不足' : '专家经验';
    return { kind: 'expert', full, label: short };
  }
  if (/指南|共识|Guideline/i.test(src)) {
    const short = src.length > 18 ? `${src.slice(0, 16)}…` : src;
    return { kind: 'guide', full, label: short || '指南' };
  }
  const short = src.length > 18 ? `${src.slice(0, 16)}…` : src || '来源';
  return { kind: 'other', full, label: short };
}

const BADGE_CLASS: Record<SourceMarkerKind, string> = {
  ref: 'src-badge src-badge-ref',
  skill: 'src-badge src-badge-skill',
  expert: 'src-badge src-badge-expert',
  guide: 'src-badge src-badge-guide',
  other: 'src-badge src-badge-other',
};

const BADGE_TW: Record<SourceMarkerKind, string> = {
  ref: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300',
  skill:
    'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300',
  expert:
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200',
  guide:
    'border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-200',
  other:
    'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300',
};

function badgeClassName(kind: SourceMarkerKind, useTailwind: boolean): string {
  if (useTailwind) {
    return `src-badge inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide align-middle mx-0.5 whitespace-nowrap ${BADGE_TW[kind]}`;
  }
  return BADGE_CLASS[kind];
}

/** 将正文中的来源标记替换为带 class 的 HTML span（打印/导出） */
export function decorateSourceMarkersHtml(html: string): string {
  if (!html) return html;
  return html.replace(SOURCE_MARKER_RE, (full) => {
    const info = classifySourceMarker(full);
    const cls = badgeClassName(info.kind, false);
    const title = full.replace(/"/g, '&quot;');
    const label = info.label
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    return `<span class="${cls}" title="${title}">${label}</span>`;
  });
}

function decorateString(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let i = 0;
  const re = new RegExp(SOURCE_MARKER_RE.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      nodes.push(text.slice(last, m.index));
    }
    const info = classifySourceMarker(m[0]);
    nodes.push(
      createElement(
        'span',
        {
          key: `${keyPrefix}-${i++}`,
          className: badgeClassName(info.kind, true),
          title: info.full,
        },
        info.label
      )
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    nodes.push(text.slice(last));
  }
  return nodes.length > 0 ? nodes : [text];
}

/** 递归装饰 ReactMarkdown 子节点中的来源标记 */
export function decorateSourceMarkerNodes(children: ReactNode, keyPrefix = 'sm'): ReactNode {
  if (children == null || typeof children === 'boolean') return children;
  if (typeof children === 'string' || typeof children === 'number') {
    const text = String(children);
    if (!SOURCE_MARKER_RE.test(text)) return children;
    SOURCE_MARKER_RE.lastIndex = 0;
    const parts = decorateString(text, keyPrefix);
    if (parts.length === 1 && parts[0] === text) return children;
    return createElement(Fragment, { key: keyPrefix }, ...parts);
  }
  if (Array.isArray(children)) {
    return children.map((child, idx) =>
      decorateSourceMarkerNodes(child, `${keyPrefix}-${idx}`)
    );
  }
  if (isValidElement(children)) {
    const el = children as ReactElement<{ children?: ReactNode }>;
    if (el.props?.children == null) return children;
    return createElement(el.type, {
      ...el.props,
      key: el.key ?? keyPrefix,
      children: decorateSourceMarkerNodes(el.props.children, `${keyPrefix}-c`),
    });
  }
  return children;
}
