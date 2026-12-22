'use client';

import { useRef, type ComponentProps } from 'react';
import type { Element, ElementContent, Root, RootContent } from 'hast';
import type { ExtraProps } from 'react-markdown';
import { SOURCE_MARKER_RE } from '@/lib/source-markers';

const sourceMarker = new RegExp(SOURCE_MARKER_RE.source);
const footerStart = /^(?:免责声明|备注(?:\s*[：:]|$)|我科随诊)/;

export function ScrollableTable({ children }: ComponentProps<'table'>) {
  return (
    <div tabIndex={0} role="region" aria-label="表格，可左右滚动" className="message-table-scroll">
      <table>{children}</table>
    </div>
  );
}

function textOf(node: RootContent): string {
  if (node.type === 'text') return node.value;
  return node.type === 'element' ? node.children.map(textOf).join('') : '';
}

function element(tagName: string, children: ElementContent[], className: string): Element {
  return { type: 'element', tagName, children, properties: { className: [className] } };
}

function hasLink(node: Element): boolean {
  return node.tagName === 'a' || node.children.some((child) => child.type === 'element' && hasLink(child));
}

function highlightConclusions(node: RootContent) {
  if (node.type !== 'element' || !['ul', 'ol', 'li', 'p'].includes(node.tagName)) return;
  if (node.tagName === 'p' || node.tagName === 'li') {
    const first = node.children[0];
    // A loose list already has its own <p>. Highlight the paragraph once.
    if (first && !(first.type === 'element' && first.tagName === 'p') &&
        /^(?:核心|主要)?结论\s*[：:]/.test(textOf(node).trimStart())) {
      const classes = node.properties.className;
      node.properties.className = [...(Array.isArray(classes) ? classes : []), 'answer-conclusion'];
      return;
    }
  }
  node.children.forEach(highlightConclusions);
}

/** Group the parsed tree so cross-section links, references and review marks stay intact. */
export function sectionizeAnswer() {
  return (tree: Root) => {
    const nodes = tree.children;
    const headings: { index: number; level: number; title: Element }[] = [];
    nodes.forEach((node, index) => {
      highlightConclusions(node);
      if (node.type !== 'element') return;
      const first = node.children[0];
      const heading = /^h([1-4])$/.exec(node.tagName);
      const numbered = node.tagName === 'p' && first?.type === 'element' && first.tagName === 'strong' &&
        /^(?:\d{1,2}|[一二三四五六七八九十]+)[.、．）)]\s*\S/.test(textOf(first).trim());
      if (!heading && !numbered) return;
      const label = textOf(node).trim();
      // A summary must not contain a second interactive link, source button or review control.
      if (!label || label.length > 90 || /[\n⟪]/.test(label) || footerStart.test(label) ||
          sourceMarker.test(label) || hasLink(node)) return;
      if (numbered) node.properties.className = ['answer-subhead'];
      const title = numbered ? element('h2', node.children, 'answer-subhead') : node;
      headings.push({ index, level: heading ? Number(heading[1]) : 2, title });
    });

    // Keep a single page title above the directory and nested headings inside their parent.
    const level = [1, 2, 3, 4].find((n) => headings.filter((h) => h.level === n).length >= 2);
    const chapters = headings.filter((h) => h.level === level);
    if (chapters.length < 2 || (chapters.length === 2 && nodes.map(textOf).join('').length < 450)) return;

    const last = chapters[chapters.length - 1].index;
    const footer = nodes.findIndex((node, i) => i > last && node.type === 'element' && (
      node.tagName === 'section' ||
      (['p', 'blockquote', 'h1', 'h2', 'h3', 'h4'].includes(node.tagName) && footerStart.test(textOf(node).trim()))
    ));
    let end = footer === -1 ? nodes.length : footer;
    while (end > last + 1 && footer !== -1) {
      const prev = nodes[end - 1];
      if ((prev.type === 'text' && !prev.value.trim()) || (prev.type === 'element' && prev.tagName === 'hr')) end--;
      else break;
    }

    const sections = chapters.map(({ index, title }, i) => {
      const body = nodes.slice(index + 1, chapters[i + 1]?.index ?? end)
        .filter((child): child is ElementContent => child.type !== 'doctype');
      const section = element('details', [
        element('summary', [title], 'answer-section-title'),
        element('div', body, 'answer-section-content'),
      ], 'answer-section');
      section.properties.open = true;
      return section;
    });
    nodes.splice(chapters[0].index, end - chapters[0].index, element('section', sections, 'answer-sections'));
  };
}

export function AnswerSections({ node, children, ...props }: ComponentProps<'section'> & ExtraProps) {
  const root = useRef<HTMLElement>(null);
  // GFM footnotes also use <section>.
  if (props.className !== 'answer-sections') return <section {...props}>{children}</section>;
  const titles = node?.children.map((child) =>
    child.type === 'element' && child.children.length ? textOf(child.children[0]).trim() : ''
  ) ?? [];
  const chapters = () => root.current?.querySelectorAll<HTMLDetailsElement>(':scope > .answer-section');
  function jump(index: number) {
    const chapter = chapters()?.[index];
    if (!chapter) return;
    chapter.open = true;
    chapter.querySelector('summary')?.focus({ preventScroll: true });
    chapter.scrollIntoView({ block: 'start' });
  }
  return (
    <section ref={root} {...props}>
      <nav className="answer-guide" aria-label="回答章节">
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
          <path d="M7 5h10M7 10h10M7 15h10M3 5h.3M3 10h.3M3 15h.3" />
        </svg>
        <select
          aria-label="跳转到章节"
          value=""
          onChange={(event) => jump(Number(event.target.value))}
        >
          <option value="" disabled>章节目录（{titles.length}）</option>
          {titles.map((title, index) => <option key={index} value={index}>{title}</option>)}
        </select>
        <button type="button" aria-label="全部展开" onClick={() => chapters()?.forEach((chapter) => { chapter.open = true; })}>
          <span>全部</span>展开
        </button>
        <button type="button" aria-label="全部收起" onClick={() => {
          chapters()?.forEach((chapter) => { chapter.open = false; });
          root.current?.scrollIntoView({ block: 'nearest' });
        }}><span>全部</span>收起</button>
      </nav>
      {children}
    </section>
  );
}
