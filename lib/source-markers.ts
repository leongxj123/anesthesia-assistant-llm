import { parseRefIndices } from './citation-utils';
import { extractClaimAroundMarker } from './citation-grounding';
import { displayEvidenceStatus, evidencePriority, visibleClaim } from './evidence-summary';
export { displayEvidenceStatus } from './evidence-summary';
import type { EvidenceCheck } from './types';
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
  return extractClaimAroundMarker(fullText, markerIndex, markerLen);
}

export { parseRefIndices };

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
  if (/证据不足|未核实|缺乏可核对|专家经验|临床共识|临床实践/.test(src)) {
    return {
      kind: 'expert',
      full,
      label: '证据不足',
      refIndices: [],
      sourceText: src,
    };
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

type Status = EvidenceCheck['status'];

export const evidenceTone: Record<Status, string> = {
  direct: 'border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-200',
  partial: BADGE_TW.expert,
  excerpt: 'border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-200',
  conflict: 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200',
  unknown: BADGE_TW.other,
};

export function evidenceForClaim(checks: EvidenceCheck[], ref: number, claim?: string) {
  const related = checks.filter((c) => c.ref === ref);
  const text = visibleClaim(claim || '');
  const exact = text ? related.filter((c) => visibleClaim(c.claim) === text) : [];
  return { items: exact.length ? exact : related, exact: exact.length > 0 };
}

function markerAssessment(info: SourceMarkerInfo, checks?: EvidenceCheck[]) {
  if (info.kind !== 'ref' || !checks?.length) return;
  const groups = info.refIndices.map((n) => evidenceForClaim(checks, n, info.contextHint));
  const items = groups.flatMap((g) => g.items);
  const ambiguous = !groups.length || groups.some((g) => !g.exact);
  if (items.some(c => displayEvidenceStatus(c) === 'conflict')) {
    return { status: 'conflict' as const, label: ambiguous ? '相关引用有冲突' : '有冲突' };
  }
  if (ambiguous) return { status: 'unknown' as const, label: '待核实，需定位原句', compact: true };
  const unresolved = items.filter(c => ['unknown', 'partial'].includes(displayEvidenceStatus(c)));
  if (unresolved.some(c => evidencePriority(c))) return { status: 'partial' as const, label: '待核实' };
  if (unresolved.length) return { status: 'unknown' as const, label: '待核实', compact: true };
  // 普通条目只显示编号，点击仍可逐篇查看依据、判读和局限。
}

function badgeClassName(kind: SourceMarkerKind, useTailwind: boolean, clickable: boolean, status?: Status): string {
  const base = useTailwind
    ? `src-badge inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide align-middle mx-0.5 whitespace-nowrap ${status ? evidenceTone[status] : BADGE_TW[kind]}`
    : BADGE_CLASS[kind];
  if (clickable && useTailwind) {
    return `${base} hand hover:brightness-95 hover:shadow-sm transition-all`;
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
  onClick: SourceMarkerClickHandler | undefined,
  fullText: string,
  offset: number,
  evidenceChecks?: EvidenceCheck[]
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
      contextHint: extractMarkerContext(fullText, offset + m.index, m[0].length),
    };
    const clickable = typeof onClick === 'function';
    const assessment = markerAssessment(info, evidenceChecks);
    nodes.push(
      createElement(
        clickable ? 'button' : 'span',
        {
          key: `${keyPrefix}-${i++}`,
          type: clickable ? 'button' : undefined,
          className: badgeClassName(info.kind, true, clickable, assessment?.status),
          'aria-label': assessment?.compact ? `${info.label}，${assessment.label}` : undefined,
          title: clickable
            ? `${assessment?.compact ? assessment.label + '，' : ''}点击定位：${info.contextHint || info.full}`
            : info.full,
          onClick: clickable
            ? (e: MouseEvent) => {
                e.preventDefault();
                e.stopPropagation();
                onClick(info);
              }
            : undefined,
        },
        assessment?.compact ? `${info.label} ?` : assessment ? `${info.label} · ${assessment.label}` : info.label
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
  evidenceChecks?: EvidenceCheck[];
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

  // Markdown 的加粗、斜体会把同一句拆成多个节点。先拼出可见文字，再按偏移定位徽章。
  function visible(node: ReactNode): string {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(visible).join('');
    if (isValidElement<{ children?: ReactNode }>(node)) {
      return node.type === 'br' ? '\n' : visible(node.props.children);
    }
    return '';
  }
  const fullText = visible(children);
  if (!fullText.includes('[参考文献') && !fullText.includes('[来源')) return children;
  let offset = 0;
  function visit(node: ReactNode, key: string): ReactNode {
    if (typeof node === 'string' || typeof node === 'number') {
      const text = String(node);
      const start = offset;
      offset += text.length;
      if (!text.includes('[')) return node;
      const parts = decorateString(text, key, onClick, fullText, start, opts.evidenceChecks);
      if (parts.length === 1 && parts[0] === text) return node;
      return createElement(Fragment, { key }, ...parts);
    }
    if (Array.isArray(node)) return node.map((child, i) => visit(child, `${key}-${i}`));
    if (!isValidElement(node)) return node;
    const el = node as ReactElement<{ children?: ReactNode }>;
    if (el.type === 'br') offset++;
    if (el.props.children == null) return node;
    if (el.type === 'button' || el.type === 'a' || el.type === 'code') {
      offset += visible(node).length;
      return node;
    }
    return createElement(el.type, { ...el.props, key: el.key ?? key }, visit(el.props.children, key + '-c'));
  }
  return visit(children, keyPrefix);
}
