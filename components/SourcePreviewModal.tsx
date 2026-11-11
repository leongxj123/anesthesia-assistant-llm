'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Citation } from '@/lib/types';
import type { SourceMarkerInfo } from '@/lib/source-markers';
import { getBuiltinKnowledgeText } from '@/lib/skill-content';
import { normalizeMarkdownEmphasis } from '@/lib/markdown-normalize';
import {
  displayCitationTitle,
  formatCitationSnippetForDisplay,
} from '@/lib/citation-utils';
import {
  locateSkillPassages,
  splitHighlightedText,
  wrapHitsForDisplay,
} from '@/lib/skill-locate';

export interface SourcePreviewState {
  info: SourceMarkerInfo;
  citations: Citation[];
  /** 复核划线点开时附带的问题说明 */
  factCheckIssue?: { quote?: string; what: string; action: string };
  /** 本轮检索到的图片/视频（证据不足预览旁路展示；需用户开启对应 scope） */
  mediaCitations?: Citation[];
}

function isImageCitation(c: Citation): boolean {
  return (
    c.metasoScope === 'image' ||
    (!!c.thumbnailUrl && c.metasoScope !== 'video') ||
    /\.(jpg|jpeg|png|gif|webp|bmp)(\?|$)/i.test(c.link || '')
  );
}

function isVideoCitation(c: Citation): boolean {
  return (
    c.metasoScope === 'video' ||
    /bilibili\.com\/video/i.test(c.link || '') ||
    /youtube\.com|youtu\.be/i.test(c.link || '')
  );
}

function sourceLabel(c: Citation): string {
  if (c.source === 'pubmed') return 'PubMed';
  if (c.source === 'metaso') {
    if (c.metasoScope === 'document') return '秘塔文库';
    if (c.metasoScope === 'image') return '秘塔图片';
    if (c.metasoScope === 'video') return '秘塔视频';
    return '秘塔学术';
  }
  if (c.source === 'deepseek') return 'DeepSeek联网';
  return '文献';
}

function CitationCard({ citation, index }: { citation: Citation; index: number }) {
  const title = displayCitationTitle(citation);
  const snippetMd = formatCitationSnippetForDisplay(citation.snippet || '');
  const showRawTitle =
    citation.title &&
    citation.title.trim() !== title &&
    citation.title.trim().length > 0;
  const asImage = isImageCitation(citation);
  const asVideo = isVideoCitation(citation);
  const thumb = citation.thumbnailUrl || (asImage ? citation.link : '');

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-600 dark:bg-slate-900">
      <div className="mb-1 flex flex-wrap items-center gap-1.5">
        <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-900/50 dark:text-blue-300">
          [{index}]
        </span>
        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          {sourceLabel(citation)}
        </span>
      </div>
      {citation.link ? (
        <a
          href={citation.link}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm font-medium text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
        >
          {title}
        </a>
      ) : (
        <p className="text-sm font-medium text-slate-800 dark:text-slate-100">{title}</p>
      )}
      {showRawTitle && (
        <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-400" title={citation.title}>
          抓取标题：{citation.title}
        </p>
      )}
      <div className="mt-1 flex flex-wrap gap-x-2 text-[11px] text-slate-400">
        {citation.authors && citation.authors.length > 0 && (
          <span>
            {citation.authors.slice(0, 3).join(', ')}
            {citation.authors.length > 3 ? ' et al.' : ''}
          </span>
        )}
        {citation.journal && citation.journal !== title && <span>{citation.journal}</span>}
        {citation.date && <span>{citation.date}</span>}
        {citation.pmid && <span>PMID:{citation.pmid}</span>}
      </div>

      {asImage && thumb && (
        <a
          href={citation.link || thumb}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 block overflow-hidden rounded-md border border-slate-100 dark:border-slate-700"
        >
          {/* 外链图片，next/image 不适用 */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={thumb}
            alt={title}
            className="max-h-56 w-full object-contain bg-slate-50 dark:bg-slate-950"
          />
        </a>
      )}

      {asVideo && (
        <div className="mt-2 overflow-hidden rounded-md border border-slate-100 dark:border-slate-700">
          {thumb ? (
            <a href={citation.link} target="_blank" rel="noopener noreferrer" className="relative block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={thumb}
                alt={title}
                className="max-h-48 w-full object-cover bg-slate-900"
              />
              <span className="absolute inset-0 flex items-center justify-center bg-black/35 text-sm font-semibold text-white">
                ▶ 打开视频
              </span>
            </a>
          ) : citation.link ? (
            <a
              href={citation.link}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 bg-slate-900 px-3 py-6 text-sm font-medium text-white hover:bg-slate-800"
            >
              ▶ 打开视频链接
            </a>
          ) : null}
        </div>
      )}

      {snippetMd && (
        <div className="chat-markdown mt-2 max-h-[50vh] overflow-auto rounded-md border border-slate-100 bg-slate-50/80 p-2.5 text-xs leading-relaxed text-slate-700 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-200">
          <ReactMarkdown remarkPlugins={[[remarkGfm, { singleTilde: false }]]}>
            {normalizeMarkdownEmphasis(snippetMd)}
          </ReactMarkdown>
        </div>
      )}
    </div>
  );
}

function MediaStrip({ items }: { items: Citation[] }) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
        本轮检索到的图片 / 视频（需已开启对应秘塔范围；仅供参考，不宜单独作为剂量依据）
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {items.slice(0, 9).map((c, i) => {
          const thumb = c.thumbnailUrl || (isImageCitation(c) ? c.link : '');
          const video = isVideoCitation(c);
          return (
            <a
              key={`${c.link}-${i}`}
              href={c.link}
              target="_blank"
              rel="noopener noreferrer"
              className="group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100 dark:border-slate-600 dark:bg-slate-950"
              title={c.title}
            >
              {thumb ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={thumb} alt={c.title} className="aspect-video w-full object-cover" />
              ) : (
                <div className="flex aspect-video items-center justify-center bg-slate-800 text-xs text-white">
                  {video ? '视频' : '媒体'}
                </div>
              )}
              {video && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/30 text-lg text-white opacity-90 group-hover:bg-black/45">
                  ▶
                </span>
              )}
              <span className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-1.5 py-0.5 text-[10px] text-white">
                {c.title}
              </span>
            </a>
          );
        })}
      </div>
    </div>
  );
}

function HighlightedPassage({ text, hitTerms }: { text: string; hitTerms: string[] }) {
  const parts = splitHighlightedText(wrapHitsForDisplay(text, hitTerms));
  return (
    <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700 dark:text-slate-200">
      {parts.map((p, i) =>
        p.hit ? (
          <mark
            key={i}
            className="rounded bg-amber-200/90 px-0.5 text-slate-900 dark:bg-amber-500/40 dark:text-amber-50"
          >
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        )
      )}
    </p>
  );
}

function filterSkillText(skillFull: string, skillQuery: string): string {
  const q = skillQuery.trim().toLowerCase();
  if (!q) return skillFull;
  const lines = skillFull.split('\n');
  const hitIdx = new Set<number>();
  lines.forEach((line, i) => {
    if (line.toLowerCase().includes(q)) {
      for (let j = Math.max(0, i - 2); j <= Math.min(lines.length - 1, i + 6); j++) {
        hitIdx.add(j);
      }
    }
  });
  if (hitIdx.size === 0) return `（未找到包含「${skillQuery}」的内置知识片段）`;
  const sorted = [...hitIdx].sort((a, b) => a - b);
  const chunks: string[] = [];
  let buf: string[] = [];
  let prev = -99;
  for (const i of sorted) {
    if (i > prev + 1 && buf.length) {
      chunks.push(buf.join('\n'));
      buf = [];
    }
    buf.push(lines[i]);
    prev = i;
  }
  if (buf.length) chunks.push(buf.join('\n'));
  return chunks.join('\n\n---\n\n');
}

export default function SourcePreviewModal({
  preview,
  onClose,
}: {
  preview: SourcePreviewState | null;
  onClose: () => void;
}) {
  const [skillQuery, setSkillQuery] = useState('');
  const [showFullSkill, setShowFullSkill] = useState(false);
  const locateRef = useRef<HTMLDivElement>(null);
  const skillFull = useMemo(() => getBuiltinKnowledgeText(), []);

  const located = useMemo(() => {
    if (!preview || preview.info.kind !== 'skill') return [];
    return locateSkillPassages(skillFull, preview.info.contextHint || '', 5);
  }, [preview, skillFull]);

  const skillFiltered = useMemo(
    () => filterSkillText(skillFull, skillQuery),
    [skillFull, skillQuery]
  );

  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [preview, onClose]);

  useEffect(() => {
    setSkillQuery('');
    setShowFullSkill(false);
  }, [preview]);

  useEffect(() => {
    if (preview?.info.kind === 'skill' && located.length > 0) {
      // 打开后滚到定位区
      requestAnimationFrame(() => {
        locateRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    }
  }, [preview, located.length]);

  if (!preview) return null;

  const { info, citations, factCheckIssue, mediaCitations = [] } = preview;
  const refCards = info.refIndices
    .map((n) => ({ n, c: citations[n - 1] }))
    .filter((x): x is { n: number; c: Citation } => !!x.c);

  const missingRefs = info.refIndices.filter((n) => !citations[n - 1]);

  const title = factCheckIssue
    ? '复核待核说明'
    : info.kind === 'ref'
      ? '参考文献原文'
      : info.kind === 'skill'
        ? 'Skill / 内置知识（已定位）'
        : info.kind === 'expert'
          ? '证据不足 / 未核实说明'
          : '来源说明';

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal
        aria-label={title}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-t-2xl border border-slate-200 bg-slate-50 shadow-xl dark:border-slate-700 dark:bg-slate-900 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-700">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</h2>
            <p className="mt-0.5 truncate text-[11px] text-slate-400" title={info.full}>
              {info.full}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
          >
            关闭
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {info.kind === 'ref' && (
            <div className="space-y-3">
              {refCards.length === 0 ? (
                <p className="text-sm text-slate-500">
                  本条消息未附带对应编号文献（可能已被过滤或未检索到）。标记：{info.label}
                </p>
              ) : (
                refCards.map(({ n, c }) => <CitationCard key={n} citation={c} index={n} />)
              )}
              {missingRefs.length > 0 && (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  编号 {missingRefs.join(', ')} 在本条引用列表中不存在。
                </p>
              )}
            </div>
          )}

          {info.kind === 'skill' && (
            <div className="space-y-4">
              {info.contextHint && (
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-600 dark:bg-slate-950">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    来自会诊正文的上下文
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {info.contextHint}
                  </p>
                </div>
              )}

              <div ref={locateRef} className="space-y-2">
                <p className="text-xs font-medium text-indigo-700 dark:text-indigo-300">
                  已定位到的内置知识片段
                  {located.length > 0 ? `（${located.length}）` : ''}
                </p>
                {located.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    未能根据上下文自动命中具体条目，可在下方搜索全文（如「嗜铬」「酚苄明」）。
                  </p>
                ) : (
                  located.map((p, idx) => (
                    <div
                      key={`${p.startLine}-${idx}`}
                      className={`rounded-lg border p-3 ${
                        idx === 0
                          ? 'border-indigo-300 bg-indigo-50/80 ring-1 ring-indigo-200 dark:border-indigo-700 dark:bg-indigo-950/40 dark:ring-indigo-900'
                          : 'border-slate-200 bg-white dark:border-slate-600 dark:bg-slate-950'
                      }`}
                    >
                      <div className="mb-1.5 flex flex-wrap items-center gap-2">
                        {idx === 0 && (
                          <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            最相关
                          </span>
                        )}
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                          {p.heading}
                        </span>
                      </div>
                      <HighlightedPassage text={p.text} hitTerms={p.hitTerms} />
                    </div>
                  ))
                )}
              </div>

              <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setShowFullSkill((v) => !v)}
                  className="text-xs font-medium text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-300"
                >
                  {showFullSkill ? '收起全文浏览' : '浏览 / 搜索完整内置知识'}
                </button>
                {showFullSkill && (
                  <div className="mt-2 space-y-2">
                    <input
                      type="search"
                      value={skillQuery}
                      onChange={(e) => setSkillQuery(e.target.value)}
                      placeholder="搜索内置知识…"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-400 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <div className="chat-markdown rounded-lg border border-indigo-100 bg-white p-3 text-xs dark:border-indigo-900 dark:bg-slate-950">
                      <ReactMarkdown remarkPlugins={[[remarkGfm, { singleTilde: false }]]}>
                        {normalizeMarkdownEmphasis(skillFiltered)}
                      </ReactMarkdown>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {(info.kind === 'expert' || factCheckIssue) && (
            <div className="space-y-3 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
              {(factCheckIssue?.quote || info.contextHint) && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs dark:border-amber-800 dark:bg-amber-950/30">
                  <p className="font-semibold text-amber-800 dark:text-amber-200">
                    {factCheckIssue ? '划线原文' : '对应正文'}
                  </p>
                  <p className="mt-1 text-amber-900/80 dark:text-amber-100/80">
                    {factCheckIssue?.quote || info.contextHint}
                  </p>
                </div>
              )}

              {factCheckIssue && (
                <div className="space-y-1.5 rounded-lg border border-amber-200 bg-white px-3 py-2.5 text-xs dark:border-amber-800 dark:bg-slate-950">
                  <p>
                    <span className="font-semibold text-amber-800 dark:text-amber-200">问题：</span>
                    {factCheckIssue.what}
                  </p>
                  {factCheckIssue.action && (
                    <p>
                      <span className="font-semibold text-amber-800 dark:text-amber-200">建议：</span>
                      {factCheckIssue.action}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-500">系统未改写正文；请医师按科室规范核对后采信。</p>
                </div>
              )}

              {!factCheckIssue && (
                <div className="space-y-2 text-xs leading-relaxed sm:text-sm">
                  <p>
                    本条<strong>没有</strong>可核对的编号文献或 Skill 条目支撑——属于模型推断或惯例写法，系统因此标为「证据不足/未核实」，而不是「专家经验」。
                  </p>
                  <p>
                    会诊依据三选一：① <code className="text-[11px]">[参考文献 k]</code>；② Skill
                    内置知识；③ 两者皆无 →{' '}
                    <code className="text-[11px]">[来源: 证据不足/未核实]</code>
                    。请勿把此类内容当作权威专家意见采信。
                  </p>
                  <p className="text-slate-500">
                    例如「术后每 2~4 h 测血糖」：机制或风险可有文献，具体频次常无硬证据 →
                    应标证据不足，并由医师按科室规范决定。
                  </p>
                </div>
              )}

              <MediaStrip items={mediaCitations} />
            </div>
          )}

          {(info.kind === 'guide' || info.kind === 'other') && (
            <div className="space-y-2 text-sm text-slate-700 dark:text-slate-200">
              {info.contextHint && (
                <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs dark:bg-slate-800">
                  对应正文：{info.contextHint}
                </p>
              )}
              <p>模型标注的来源名称如下（系统未内嵌该指南全文，请自行核对权威原文）：</p>
              <p className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-950">
                {info.sourceText || info.full}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
