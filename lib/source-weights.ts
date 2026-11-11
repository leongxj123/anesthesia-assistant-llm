import type { LiteratureSource, SourceWeights } from './types';

export type { SourceWeights };

/** 默认：秘塔 > PubMed > DeepSeek */
export const DEFAULT_SOURCE_WEIGHTS: SourceWeights = {
  metaso: 3,
  pubmed: 2,
  deepseek: 1,
};

const MIN_W = 1;
const MAX_W = 10;

function clampWeight(n: unknown, fallback: number): number {
  const v = typeof n === 'number' ? n : Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(MAX_W, Math.max(MIN_W, Math.round(v)));
}

export function normalizeSourceWeights(raw?: Partial<SourceWeights> | null): SourceWeights {
  return {
    metaso: clampWeight(raw?.metaso, DEFAULT_SOURCE_WEIGHTS.metaso),
    pubmed: clampWeight(raw?.pubmed, DEFAULT_SOURCE_WEIGHTS.pubmed),
    deepseek: clampWeight(raw?.deepseek, DEFAULT_SOURCE_WEIGHTS.deepseek),
  };
}

/** 相关度分差在此阈值内视为「差不多」，改用来源权重决胜 */
export const SOURCE_WEIGHT_TIE_EPS = 0.5;

export function sourceWeightOf(
  source: LiteratureSource | string | undefined,
  weights: SourceWeights = DEFAULT_SOURCE_WEIGHTS
): number {
  if (source === 'metaso' || source === 'pubmed' || source === 'deepseek') {
    return weights[source];
  }
  return 0;
}
