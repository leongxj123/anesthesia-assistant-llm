import {
  createElement,
  Fragment,
  isValidElement,
  type MouseEvent,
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
  /** 参考文献编号（1-based），仅 kind=ref */
  refIndices: number[];
  /** [来源: …] 内文 */
  sourceText: string;
  /** 标记所在句子/短上下文，用于 Skill 精确定位 */
  contextHint?: string;
}

export type SourceMarkerClickHandler = (info: SourceMarkerInfo) => void;

/** 匹配 [参考文献 …] 与 [来源: …] / [来源：…] */
export const SOURCE_MARKER_RE =
  /\[(?:参考文献\s*[^\]]+|来源\s*[:：][^\]]+)\]/g;

/** 从标记所在位置截取所属句子/短上下文（供 Skill 定位） */
export function extractMarkerContext(fullText: string, markerIndex: number, markerLen: number): string {
  if (!fullText || markerIndex < 0) return '';
  const before = fullText.slice(0, markerIndex);
  const after = fullText.slice(markerIndex + markerLen);

  const boundaryBefore = Math.max(
    before.lastIndexOf('。'),
    before.lastIndexOf('；'),
    before.lastIndexOf('\n'),
    before.lastIndexOf('！'),
    before.lastIndexOf('？')
  );
  const start = boundaryBefore >= 0 ? boundaryBefore + 1 : Math.max(0, markerIndex - 120);

  const afterBoundary = after.search(/[。；\n！？]/);
  const end =
    afterBoundary >= 0
      ? markerIndex + markerLen + afterBoundary
      : Math.min(fullText.length, markerIndex + markerLen + 100);

  return fullText
    .slice(start, end)
    .replace(SOURCE_MARKER_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseRefIndices(innerOrFull: string): number[] {
  const inner = innerOrFull.replace(/^\[|\]$/g, '').trim();
  const numsPart = inner.replace(/^参考文献\s*/, '');
  return numsPart
    .split(/[,，、\s]+/)
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n >= 1);
}

export function classifySourceMarker(full: string): SourceMarkerInfo {
  const inner = full.replace(/^\[|\]$/g, '').trim();

  if (/^参考文献/.test(inner)) {
    const refIndices = parseRefIndices(inner);
    const nums = refIndices.join(',');
    return {
      kind: 'ref',
      full,
      label: nums ? `文献 ${nums}` : '文献',
      refIndices,
      sourceText: '',
    };
  }

  const src = inner.replace(/^来源\s*[:：]\s*/, '').trim();
  if (/Skill|内置知识/i.test(src)) {
    return { kind: 'skill', full, label: 'Skill 内置', refIndices: [], sourceText: src };
  }
  if (/专家经验|临床共识|临床实践|证据不足/.test(src)) {
    const short = /证据不足/.test(src) ? '专家经验·证据不足' : '专家经验';
    return { kind: 'expert', full, label: short, refIndices: [], sourceText: src };
  }
  if (/指南|共识|Guideline/i.test(src)) {
    const short = src.length > 18 ? `${src.slice(0, 16)}…` : src;
    return { kind: 'guide', full, label: short || '指南', refIndices: [], sourceText: src };
  }
  const short = src.length > 18 ? `${src.slice(0, 16)}…` : src || '来源';
  return { kind: 'other', full, label: short, refIndices: [], sourceText: src };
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

function badgeClassName(kind: SourceMarkerKind, useTailwind: boolean, clickable: boolean): string {
  const base = useTailwind
    ? `src-badge inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide align-middle mx-0.5 whitespace-nowrap ${BADGE_TW[kind]}`
    : BADGE_CLASS[kind];
  if (clickable && useTailwind) {
    return `${base} cursor-pointer hover:brightness-95 hover:shadow-sm transition-all`;
  }
  return base;
}

/** 将正文中的来源标记替换为带 class 的 HTML span（打印/导出） */
export function decorateSourceMarkersHtml(html: string): string {
  if (!html) return html;
  return html.replace(SOURCE_MARKER_RE, (full) => {
    const info = classifySourceMarker(full);
    const cls = badgeClassName(info.kind, false, false);
    const title = full.replace(/"/g, '&quot;');
    const label = info.label
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    return `<span class="${cls}" title="${title}">${label}</span>`;
  });
}

function decorateString(
  text: string,
  keyPrefix: string,
  onClick?: SourceMarkerClickHandler
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let i = 0;
  const re = new RegExp(SOURCE_MARKER_RE.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      nodes.push(text.slice(last, m.index));
    }
    const info: SourceMarkerInfo = {
      ...classifySourceMarker(m[0]),
      contextHint: extractMarkerContext(text, m.index, m[0].length),
    };
    const clickable = typeof onClick === 'function';
    nodes.push(
      createElement(
        clickable ? 'button' : 'span',
        {
          key: `${keyPrefix}-${i++}`,
          type: clickable ? 'button' : undefined,
          className: badgeClassName(info.kind, true, clickable),
          title: clickable
            ? `点击定位：${info.contextHint || info.full}`
            : info.full,
          onClick: clickable
            ? (e: MouseEvent) => {
                e.preventDefault();
                e.stopPropagation();
                onClick(info);
              }
            : undefined,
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

export interface DecorateSourceOptions {
  onClick?: SourceMarkerClickHandler;
  keyPrefix?: string;
}

/** 递归装饰 ReactMarkdown 子节点中的来源标记 */
export function decorateSourceMarkerNodes(
  children: ReactNode,
  options: DecorateSourceOptions | string = 'sm'
): ReactNode {
  const opts: DecorateSourceOptions =
    typeof options === 'string' ? { keyPrefix: options } : options;
  const keyPrefix = opts.keyPrefix ?? 'sm';
  const onClick = opts.onClick;

  if (children == null || typeof children === 'boolean') return children;
  if (typeof children === 'string' || typeof children === 'number') {
    const text = String(children);
    if (!SOURCE_MARKER_RE.test(text)) return children;
    SOURCE_MARKER_RE.lastIndex = 0;
    const parts = decorateString(text, keyPrefix, onClick);
    if (parts.length === 1 && parts[0] === text) return children;
    return createElement(Fragment, { key: keyPrefix }, ...parts);
  }
  if (Array.isArray(children)) {
    return children.map((child, idx) =>
      decorateSourceMarkerNodes(child, { onClick, keyPrefix: `${keyPrefix}-${idx}` })
    );
  }
  if (isValidElement(children)) {
    const el = children as ReactElement<{ children?: ReactNode }>;
    if (el.props?.children == null) return children;
    return createElement(el.type, {
      ...el.props,
      key: el.key ?? keyPrefix,
      children: decorateSourceMarkerNodes(el.props.children, {
        onClick,
        keyPrefix: `${keyPrefix}-c`,
      }),
    });
  }
  return children;
}
