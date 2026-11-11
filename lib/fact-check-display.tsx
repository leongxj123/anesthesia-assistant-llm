import {
  createElement,
  Fragment,
  isValidElement,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { splitFactCheckMarks, type FactCheckIssue } from './reply-fact-check';

export type FactCheckMarkClickHandler = (quote: string, issue?: FactCheckIssue) => void;

export interface DecorateFactCheckOptions {
  onClick?: FactCheckMarkClickHandler;
  issues?: FactCheckIssue[];
  keyPrefix?: string;
}

function findIssueForQuote(quote: string, issues?: FactCheckIssue[]): FactCheckIssue | undefined {
  if (!issues?.length || !quote) return undefined;
  const exact = issues.find((i) => (i.quote || '').trim() === quote);
  if (exact) return exact;
  return issues.find((i) => {
    const q = (i.quote || '').trim();
    return q.length >= 4 && (quote.includes(q) || q.includes(quote));
  });
}

function decorateString(
  text: string,
  keyPrefix: string,
  onClick?: FactCheckMarkClickHandler,
  issues?: FactCheckIssue[]
): ReactNode {
  if (!text.includes('⟪')) return text;
  const parts = splitFactCheckMarks(text);
  if (parts.length === 1 && !parts[0].marked) return text;
  const clickable = typeof onClick === 'function';
  return createElement(
    Fragment,
    { key: keyPrefix },
    ...parts.map((p, i) => {
      if (!p.marked) return p.text;
      const issue = findIssueForQuote(p.text, issues);
      const title = issue
        ? `点击查看：${issue.what}`
        : clickable
          ? '点击查看复核说明'
          : '复核待核对';
      return createElement(
        clickable ? 'button' : 'span',
        {
          key: `${keyPrefix}-m${i}`,
          type: clickable ? 'button' : undefined,
          className: clickable
            ? 'fact-check-mark fact-check-mark-btn'
            : 'fact-check-mark',
          title,
          onClick: clickable
            ? (e: MouseEvent) => {
                e.preventDefault();
                e.stopPropagation();
                onClick(p.text, issue);
              }
            : undefined,
        },
        p.text
      );
    })
  );
}

/** 递归把 ⟪片段⟫ 渲染为可点击划线标注 */
export function decorateFactCheckMarkNodes(
  children: ReactNode,
  options: DecorateFactCheckOptions | string = 'fc'
): ReactNode {
  const opts: DecorateFactCheckOptions =
    typeof options === 'string' ? { keyPrefix: options } : options;
  const keyPrefix = opts.keyPrefix ?? 'fc';
  const onClick = opts.onClick;
  const issues = opts.issues;

  if (children == null || typeof children === 'boolean') return children;
  if (typeof children === 'string' || typeof children === 'number') {
    return decorateString(String(children), keyPrefix, onClick, issues);
  }
  if (Array.isArray(children)) {
    return children.map((child, idx) =>
      decorateFactCheckMarkNodes(child, {
        onClick,
        issues,
        keyPrefix: `${keyPrefix}-${idx}`,
      })
    );
  }
  if (isValidElement(children)) {
    const el = children as ReactElement<{ children?: ReactNode }>;
    return createElement(el.type, {
      ...el.props,
      key: el.key ?? keyPrefix,
      children: decorateFactCheckMarkNodes(el.props.children, {
        onClick,
        issues,
        keyPrefix: `${keyPrefix}-c`,
      }),
    });
  }
  return children;
}

export function stripFactCheckMarks(text: string): string {
  return text.replace(/⟪([^⟫]+)⟫/g, '$1');
}

/** 本轮检索到的图片/视频（供证据不足预览旁路展示） */
export function pickMediaCitations(citations: CitationLike[] | undefined): CitationLike[] {
  if (!citations?.length) return [];
  return citations.filter(
    (c) => c.metasoScope === 'image' || c.metasoScope === 'video' || isLikelyMediaUrl(c.link)
  );
}

type CitationLike = {
  link?: string;
  metasoScope?: string;
  thumbnailUrl?: string;
  title?: string;
};

function isLikelyMediaUrl(link?: string): boolean {
  if (!link) return false;
  return (
    /\.(jpg|jpeg|png|gif|webp|bmp)(\?|$)/i.test(link) ||
    /bilibili\.com\/video/i.test(link) ||
    /youtube\.com|youtu\.be/i.test(link)
  );
}
