import type { LiteratureConfig, LiteratureSource, MetasoScope } from './types';
import { normalizeMetasoScopes } from './metaso-search';
import { normalizeSourceWeights } from './source-weights';

const SOURCES: LiteratureSource[] = ['deepseek', 'metaso', 'pubmed'];
export const LITERATURE_CONFIG_KEY = 'litConfig';

/** 未选择的来源不补回。只有缺失或损坏的配置才使用默认列表。 */
export function normalizeLiteratureConfig(
  raw: Partial<LiteratureConfig> | null,
  scopes?: MetasoScope[]
): LiteratureConfig {
  const sources = Array.isArray(raw?.sources)
    ? [...new Set(raw.sources.filter((source) => SOURCES.includes(source)))]
    : [];
  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : true,
    sources: sources.length ? sources : [...SOURCES],
    sourceWeights: normalizeSourceWeights(raw?.sourceWeights),
    metasoScopes: normalizeMetasoScopes(scopes ?? raw?.metasoScopes),
  };
}

export function loadLiteratureConfig(scopes?: MetasoScope[]): LiteratureConfig {
  const stored = localStorage.getItem(LITERATURE_CONFIG_KEY);
  return normalizeLiteratureConfig(stored ? JSON.parse(stored) : null, scopes);
}

export function saveLiteratureConfig({ enabled, sources, sourceWeights }: LiteratureConfig) {
  // 秘塔范围仅由 API 设置保存，避免两个键中的旧值相互覆盖。
  localStorage.setItem(LITERATURE_CONFIG_KEY, JSON.stringify({ enabled, sources, sourceWeights }));
}
