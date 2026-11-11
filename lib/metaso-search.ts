import type { Citation, MetasoScope } from './types';

/** 秘塔检索（官方 /api/v1/search），勿再用 chat/completions 冒充检索 */
export const METASO_SEARCH_URL = 'https://metaso.cn/api/v1/search';

export const ALL_METASO_SCOPES: MetasoScope[] = ['scholar', 'document', 'image', 'video'];

/** 默认：学术 + 文库（图片/视频需显式开启，证据较弱） */
export const DEFAULT_METASO_SCOPES: MetasoScope[] = ['scholar', 'document'];

export const METASO_SCOPE_INFO: Record<
  MetasoScope,
  { label: string; shortLabel: string; desc: string; responseKey: string }
> = {
  scholar: {
    label: '学术检索',
    shortLabel: '秘塔学术',
    desc: '论文 / 期刊 / 万方等学术条目',
    responseKey: 'scholars',
  },
  document: {
    label: '文库检索',
    shortLabel: '秘塔文库',
    desc: 'PDF / 讲义 / 说明书等文档',
    responseKey: 'documents',
  },
  image: {
    label: '图片检索',
    shortLabel: '秘塔图片',
    desc: '解剖示意、器械图等（慎作剂量依据）',
    responseKey: 'images',
  },
  video: {
    label: '视频检索',
    shortLabel: '秘塔视频',
    desc: '操作演示等视频（慎作剂量依据）',
    responseKey: 'videos',
  },
};

export function normalizeMetasoScopes(raw: unknown): MetasoScope[] {
  if (!Array.isArray(raw)) return [...DEFAULT_METASO_SCOPES];
  const allowed = new Set<MetasoScope>(ALL_METASO_SCOPES);
  const out: MetasoScope[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const scope = item as MetasoScope;
    if (!allowed.has(scope) || out.includes(scope)) continue;
    out.push(scope);
  }
  return out.length > 0 ? out : [...DEFAULT_METASO_SCOPES];
}

export function metasoScopeLabel(scope?: MetasoScope | null): string {
  if (!scope) return METASO_SCOPE_INFO.scholar.shortLabel;
  return METASO_SCOPE_INFO[scope]?.shortLabel || METASO_SCOPE_INFO.scholar.shortLabel;
}

export interface MetasoHit {
  title?: string;
  link?: string;
  imageUrl?: string;
  snippet?: string;
  score?: string;
  authors?: string[];
  date?: string;
  position?: number;
  duration?: string;
  coverImage?: string;
  imageWidth?: number;
  imageHeight?: number;
}

export interface MetasoSearchResponse {
  credits?: number;
  scholars?: MetasoHit[];
  documents?: MetasoHit[];
  images?: MetasoHit[];
  videos?: MetasoHit[];
  total?: number;
  error?: string;
  message?: string;
}

function authorsOf(hit: MetasoHit): string[] | undefined {
  if (!Array.isArray(hit.authors)) return undefined;
  const authors = hit.authors.map((a) => String(a).trim()).filter(Boolean);
  return authors.length > 0 ? authors : undefined;
}

function mapHitsToCitations(hits: MetasoHit[] | undefined | null, scope: MetasoScope): Citation[] {
  if (!Array.isArray(hits) || hits.length === 0) return [];
  const out: Citation[] = [];
  for (const hit of hits) {
    const title = (hit.title || '').trim();
    const link =
      scope === 'image'
        ? (hit.imageUrl || hit.link || '').trim()
        : (hit.link || hit.imageUrl || '').trim();
    if (!title || !link) continue;

    let snippet = (hit.snippet || '').trim();
    if (!snippet && scope === 'image') {
      const w = hit.imageWidth;
      const h = hit.imageHeight;
      snippet = w && h ? `图片 ${w}×${h}` : '图片结果（无可核对文字摘录）';
    }
    if (!snippet && scope === 'video' && hit.duration) {
      snippet = `视频时长约 ${hit.duration}s`;
    }

    const citation: Citation = {
      title,
      link,
      source: 'metaso',
      metasoScope: scope,
      snippet: snippet || undefined,
      date: (hit.date || '').trim() || undefined,
      journal: METASO_SCOPE_INFO[scope].shortLabel,
    };
    const thumb =
      scope === 'image'
        ? link
        : scope === 'video'
          ? (hit.coverImage || '').trim()
          : '';
    if (thumb) citation.thumbnailUrl = thumb;
    const authors = authorsOf(hit);
    if (authors) citation.authors = authors;
    out.push(citation);
  }
  return out;
}

/** 从单次 /search 响应当中按 scope 抽出引用 */
export function mapMetasoResponseToCitations(
  data: MetasoSearchResponse,
  scope: MetasoScope
): Citation[] {
  switch (scope) {
    case 'scholar':
      return mapHitsToCitations(data.scholars, 'scholar');
    case 'document':
      return mapHitsToCitations(data.documents, 'document');
    case 'image':
      return mapHitsToCitations(data.images, 'image');
    case 'video':
      return mapHitsToCitations(data.videos, 'video');
    default:
      return [];
  }
}

/** @deprecated 使用 mapMetasoResponseToCitations */
export function mapMetasoScholarsToCitations(
  scholars: MetasoHit[] | undefined | null,
  source: Citation['source'] = 'metaso'
): Citation[] {
  return mapHitsToCitations(scholars, 'scholar').map((c) => ({ ...c, source }));
}

/** 把条目压成可读摘要，供 Agent 上下文（不可单独当编号文献） */
export function formatMetasoScholarsContent(citations: Citation[]): string {
  if (citations.length === 0) return '';
  return citations
    .map((c, i) => {
      const kind = c.metasoScope ? metasoScopeLabel(c.metasoScope) : '秘塔';
      const snip = (c.snippet || '').trim();
      return snip
        ? `${i + 1}. [${kind}] ${c.title}\n${snip.slice(0, 280)}`
        : `${i + 1}. [${kind}] ${c.title}`;
    })
    .join('\n\n');
}

export function buildMetasoSearchBody(
  query: string,
  scope: MetasoScope = 'scholar',
  size = 10
): Record<string, unknown> {
  return {
    q: query.slice(0, 500),
    scope,
    includeSummary: false,
    size: String(Math.min(Math.max(size, 1), 20)),
    conciseSnippet: true,
  };
}
