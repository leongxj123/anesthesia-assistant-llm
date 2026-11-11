import {
  createElement,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { splitFactCheckMarks } from './reply-fact-check';

function decorateString(text: string, keyPrefix: string): ReactNode {
  if (!text.includes('⟪')) return text;
  const parts = splitFactCheckMarks(text);
  if (parts.length === 1 && !parts[0].marked) return text;
  return createElement(
    Fragment,
    { key: keyPrefix },
    ...parts.map((p, i) =>
      p.marked
        ? createElement(
            'span',
            {
              key: `${keyPrefix}-m${i}`,
              className: 'fact-check-mark',
              title: '复核待核对',
            },
            p.text
          )
        : p.text
    )
  );
}

/** 递归把 ⟪片段⟫ 渲染为下划线标注 */
export function decorateFactCheckMarkNodes(children: ReactNode, keyPrefix = 'fc'): ReactNode {
  if (children == null || typeof children === 'boolean') return children;
  if (typeof children === 'string' || typeof children === 'number') {
    return decorateString(String(children), keyPrefix);
  }
  if (Array.isArray(children)) {
    return children.map((child, idx) =>
      decorateFactCheckMarkNodes(child, `${keyPrefix}-${idx}`)
    );
  }
  if (isValidElement(children)) {
    const el = children as ReactElement<{ children?: ReactNode }>;
    return createElement(el.type, {
      ...el.props,
      key: el.key ?? keyPrefix,
      children: decorateFactCheckMarkNodes(el.props.children, `${keyPrefix}-c`),
    });
  }
  return children;
}

export function stripFactCheckMarks(text: string): string {
  return text.replace(/⟪([^⟫]+)⟫/g, '$1');
}
