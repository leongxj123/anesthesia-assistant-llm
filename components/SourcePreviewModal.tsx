'use client';

import { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import PanelDialog from '@/components/PanelDialog';
import { EvidencePassage } from '@/components/EvidenceReview';
import { ScrollableTable } from '@/components/AnswerSections';
import remarkGfm from 'remark-gfm';
import type { Citation, EvidenceCheck } from '@/lib/types';
import { evidenceForClaim, type SourceMarkerInfo } from '@/lib/source-markers';
import { getBuiltinKnowledgeText } from '@/lib/skill-content';
import { locateCitationPassage } from '@/lib/citation-grounding';
import { citationProvenance, normalizeDoi } from '@/lib/citation-quality';
import { normalizeMarkdownEmphasis } from '@/lib/markdown-normalize';
import { citationAuthors, citationDate, displayCitationTitle } from '@/lib/citation-utils';
import {
  locateSkillPassages,
  splitHighlightedText,
  wrapHitsForDisplay,
} from '@/lib/skill-locate';

export interface SourcePreviewState {
  info: SourceMarkerInfo;
  citations: Citation[];
  evidenceChecks?: EvidenceCheck[];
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

function CitationCard({ citation, index, claim, checks = [] }: {
  citation: Citation; index: number; claim?: string; checks?: EvidenceCheck[];
}) {
  const { items, exact } = evidenceForClaim(checks, index, claim);
  const passage = !items.length && claim && locateCitationPassage(claim, citation);
  const title = displayCitationTitle(citation);
  const abstract = citation.abstract?.trim();
  const snippet = citation.excerptOmitted ? undefined : citation.snippet?.trim();
  const showSnippet = snippet && snippet !== citation.title.trim() && !abstract?.startsWith(snippet);
  const doi = normalizeDoi(citation.doi);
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
        <span className="rounded bg-blue-100 px-1.5 py-0.5 text-xs font-semibold text-blue-700 dark:bg-blue-900/50 dark:text-blue-300">
          [{index}]
        </span>
        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          {sourceLabel(citation)}
        </span>
        <span className="text-xs text-slate-600 dark:text-slate-300">{citationProvenance(citation)}</span>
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
        <p className="mt-0.5 line-clamp-2 text-xs text-slate-600 dark:text-slate-400" title={citation.title}>
          抓取标题：{citation.title}
        </p>
      )}
      <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-300">
        {citation.authors && citation.authors.length > 0 && (
          <span>{citationAuthors(citation, 3)}</span>
        )}
        {citation.journal && citation.journal !== title && <span>{citation.journal}</span>}
        {citation.date && <span>{citationDate(citation)}</span>}
        {citation.publicationTypes?.length ? <span>{citation.publicationTypes.join(' · ')}</span> : null}
        {citation.pmid && (
          <a
            href={'https://pubmed.ncbi.nlm.nih.gov/' + encodeURIComponent(citation.pmid) + '/'}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-700 hover:underline dark:text-blue-300"
          >
            PMID {citation.pmid}
          </a>
        )}
        {doi && (
          <a
            href={'https://doi.org/' + doi.split('/').map(encodeURIComponent).join('/')}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all text-blue-700 hover:underline dark:text-blue-300"
          >
            DOI {doi}
          </a>
        )}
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

      {citation.pdfStatus && citation.pdfStatus !== 'read' && (
        <p className="mt-2 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
          {citation.pdfStatus === 'mismatch' ? 'PDF 与题录不符，未采用该文件。'
            : citation.pdfStatus === 'partial' ? '仅读取部分 PDF 内容，其他页面可能含有限制条件。'
            : '未取得可核对的 PDF 正文。'}
        </p>
      )}
      {items.length > 0 && !exact && (
        <p className="mt-3 text-sm text-amber-900 dark:text-amber-200">
          未能与当前片段逐字对应。下方列出这篇文献在本条回复中的相关核对结果。
        </p>
      )}
      {items.map((item, i) => (
        <EvidencePassage citation={citation} check={item} showClaim={!exact} key={i} />
      ))}
      {items.length === 0 && !asImage && !asVideo && (
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">尚无这条引用的逐句核对结果。</p>
      )}
      {passage && (
        <div className="mt-3 rounded-md border-l-2 border-blue-400 bg-blue-50 p-2.5 text-sm dark:bg-blue-950/40">
          <p className="font-semibold text-blue-800 dark:text-blue-200">词语匹配片段 · 仅供定位</p>
          <blockquote className="mt-1 whitespace-pre-wrap break-words leading-relaxed">{passage}</blockquote>
        </div>
      )}

      {abstract && (
        <div className="mt-3 space-y-1 rounded-md bg-slate-50 p-2.5 text-sm leading-relaxed text-slate-700 dark:bg-slate-950/60 dark:text-slate-200">
          <p className="font-semibold">文献摘要</p>
          {abstract.length > 320 ? (
            <details className="group">
              <summary className="min-h-11 cursor-pointer list-none py-2">
                <span className="mb-1.5 block whitespace-pre-wrap break-words group-open:hidden">
                  {abstract.slice(0, 320)}…
                </span>
                <span className="text-blue-700 group-open:hidden dark:text-blue-300">展开完整摘要</span>
                <span className="hidden text-blue-700 group-open:inline dark:text-blue-300">收起摘要</span>
              </summary>
              <p className="mt-1.5 whitespace-pre-wrap break-words">{abstract}</p>
            </details>
          ) : (
            <p className="whitespace-pre-wrap break-words">{abstract}</p>
          )}
        </div>
      )}
      {showSnippet && (
        <details className="mt-2 rounded-md bg-slate-50 px-2.5 text-sm leading-relaxed text-slate-700 dark:bg-slate-950/60 dark:text-slate-200">
          <summary className="min-h-11 cursor-pointer py-2.5 font-semibold">检索摘录 · 可能存在识别错误</summary>
          <p className="whitespace-pre-wrap break-words pb-2.5">{snippet}</p>
        </details>
      )}
      {citation.excerptOmitted && (
        <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          检索摘录未能在单页完整复现，已隐藏。请以 PDF 页面为准。
        </p>
      )}
      {!abstract && !showSnippet && !asImage && !asVideo && !items.some((c) => c.basis === 'pdf' && c.quote) && (
        <p className="mt-2 rounded-md bg-amber-50 px-2.5 py-2 text-sm leading-relaxed text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {citation.pdfUrl && (citation.pdfStatus === 'read' || citation.pdfStatus === 'partial')
            ? <a href={citation.pdfUrl} target="_blank" rel="noopener noreferrer" className="underline">未能定位支持原句，请打开 PDF 核对。</a>
            : '仅有题录，未获取摘要或摘录。请在文献页面核对具体数值和结论。'}
        </p>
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
              <span className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-1.5 py-0.5 text-xs text-white">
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
    <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-200">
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
  const isSkill = preview?.info.kind === 'skill';
  const skillFull = useMemo(() => isSkill ? getBuiltinKnowledgeText() : '', [isSkill]);

  const located = useMemo(() => {
    if (!preview || preview.info.kind !== 'skill') return [];
    return locateSkillPassages(skillFull, preview.info.contextHint || '', 5);
  }, [preview, skillFull]);

  const skillFiltered = useMemo(
    () => filterSkillText(skillFull, skillQuery),
    [skillFull, skillQuery]
  );

  if (!preview) return null;

  const { info, citations, factCheckIssue, mediaCitations = [] } = preview;
  const refIndices = [...new Set(info.refIndices)];
  const refCards = refIndices
    .map((n) => ({ n, c: citations[n - 1] }))
    .filter((x): x is { n: number; c: Citation } => !!x.c);

  const missingRefs = refIndices.filter((n) => !citations[n - 1]);
  const references = (
    <div className="space-y-3">
      {refCards.map(({ n, c }) => (
        <CitationCard key={n} citation={c} index={n} claim={info.contextHint} checks={preview.evidenceChecks} />
      ))}
      {missingRefs.length > 0 && (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          当前消息缺少编号为 {missingRefs.join('、')} 的文献，无法核对。
        </p>
      )}
    </div>
  );

  const title = factCheckIssue
    ? '待核问题与相关文献'
    : info.kind === 'ref'
      ? '参考文献与引用依据'
      : info.kind === 'skill'
        ? (located.length ? '内置知识（已定位）' : '内置知识检索')
        : info.kind === 'expert'
          ? '证据不足 / 未核实说明'
          : '来源说明';

  return (
    <PanelDialog label={title} onClose={onClose}>
      <div className="source-preview-panel flex flex-col overflow-hidden bg-slate-50 shadow-xl dark:bg-slate-900">
        <div className="source-preview-header flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100">{title}</h2>
            <p className="mt-0.5 truncate text-xs text-slate-600 dark:text-slate-400" title={info.full}>
              {info.full}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-medium text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-slate-800"
          >
            关闭
          </button>
        </div>

        <div className="source-preview-body min-h-0 overflow-y-auto overscroll-contain" tabIndex={0} role="region" aria-label="来源详情">
          {!factCheckIssue && info.kind === 'ref' && (
            <div className="space-y-3">
              {info.contextHint && (
                <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-sm text-blue-950 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-100">
                  <p className="font-semibold">对应正文</p>
                  <blockquote className="mt-1 whitespace-pre-wrap break-words leading-relaxed">
                    {info.contextHint}
                  </blockquote>
                </div>
              )}
              {refIndices.length === 0 && (
                <p className="text-sm text-slate-600 dark:text-slate-400">未找到可核对的文献编号。</p>
              )}
              {preview.evidenceChecks?.length ? (
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  以下为自动核对结果。请结合原文上下文确认适用人群、剂量与限制条件。
                </p>
              ) : null}
              {references}
            </div>
          )}

          {!factCheckIssue && info.kind === 'skill' && (
            <div className="space-y-4">
              {info.contextHint && (
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-600 dark:bg-slate-950">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                    来自会诊正文的上下文
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {info.contextHint}
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <p className="text-xs font-medium text-indigo-700 dark:text-indigo-300">
                  已定位到的内置知识片段
                  {located.length > 0 ? `（${located.length}）` : ''}
                </p>
                {located.length === 0 ? (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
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
                          <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-xs font-semibold text-white">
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
                  aria-expanded={showFullSkill}
                  onClick={() => setShowFullSkill((v) => !v)}
                  className="min-h-11 text-sm font-medium text-indigo-700 hover:underline dark:text-indigo-300"
                >
                  {showFullSkill ? '收起全文浏览' : '浏览 / 搜索完整内置知识'}
                </button>
                {showFullSkill && (
                  <div className="mt-2 space-y-2">
                    <input
                      type="search"
                      value={skillQuery}
                      onChange={(e) => setSkillQuery(e.target.value)}
                      aria-label="搜索内置知识"
                      placeholder="搜索内置知识…"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-base focus:border-indigo-400 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <div className="chat-markdown rounded-lg border border-indigo-100 bg-white p-3 text-sm dark:border-indigo-900 dark:bg-slate-950">
                      <ReactMarkdown components={{ table: ScrollableTable }} remarkPlugins={[[remarkGfm, { singleTilde: false }]]}>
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
              {factCheckIssue && !factCheckIssue.quote && !info.contextHint && (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  未能唯一定位原句，请结合正文上下文核对这条意见。
                </p>
              )}
              {(factCheckIssue?.quote || info.contextHint) && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-sm dark:border-amber-800 dark:bg-amber-950/30">
                  <p className="font-semibold text-amber-800 dark:text-amber-200">
                    {factCheckIssue ? '待核对原句' : '对应正文'}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere] text-amber-900/80 dark:text-amber-100/80">
                    {factCheckIssue?.quote || info.contextHint}
                  </p>
                </div>
              )}

              {factCheckIssue && (
                <div className="space-y-1.5 rounded-lg border border-amber-200 bg-white px-3 py-2.5 text-sm dark:border-amber-800 dark:bg-slate-950">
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
                  <p className="text-xs text-slate-600 dark:text-slate-400">正文保持原样，请人工核对后采信。</p>
                </div>
              )}

              {factCheckIssue && refIndices.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold">复核涉及的文献</h3>
                  {references}
                </section>
              )}

              {!factCheckIssue && (
                <div className="space-y-2 text-sm leading-relaxed">
                  <p>这处表述缺少可核对的直接依据。请查阅原始指南或研究，确认适用条件后再作判断。</p>
                  <p className="text-slate-600 dark:text-slate-400">
                    涉及剂量、用药途径、时间窗或禁忌证时，请逐项核实，勿直接据此调整诊疗方案。
                  </p>
                </div>
              )}

              <MediaStrip items={mediaCitations} />
            </div>
          )}

          {!factCheckIssue && (info.kind === 'guide' || info.kind === 'other') && (
            <div className="space-y-2 text-sm text-slate-700 dark:text-slate-200">
              {info.contextHint && (
                <p className="rounded-lg bg-slate-100 px-3 py-2 text-sm dark:bg-slate-800">
                  对应正文：{info.contextHint}
                </p>
              )}
              <p>此处仅有模型标注的来源名称，未定位到可以核对的原文。</p>
              <p className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-950">
                {info.sourceText || info.full}
              </p>
            </div>
          )}
        </div>
      </div>
    </PanelDialog>
  );
}
