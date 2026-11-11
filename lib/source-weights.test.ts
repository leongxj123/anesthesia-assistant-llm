import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_SOURCE_WEIGHTS,
  normalizeSourceWeights,
  sourceWeightOf,
} from './source-weights';

describe('source-weights', () => {
  it('defaults metaso > pubmed > deepseek', () => {
    assert.ok(DEFAULT_SOURCE_WEIGHTS.metaso > DEFAULT_SOURCE_WEIGHTS.pubmed);
    assert.ok(DEFAULT_SOURCE_WEIGHTS.pubmed > DEFAULT_SOURCE_WEIGHTS.deepseek);
  });

  it('clamps and fills missing weights', () => {
    const w = normalizeSourceWeights({ metaso: 99, deepseek: 0 });
    assert.equal(w.metaso, 10);
    assert.equal(w.deepseek, 1);
    assert.equal(w.pubmed, DEFAULT_SOURCE_WEIGHTS.pubmed);
  });

  it('sourceWeightOf falls back for unknown', () => {
    assert.equal(sourceWeightOf('metaso'), DEFAULT_SOURCE_WEIGHTS.metaso);
    assert.equal(sourceWeightOf('other'), 0);
  });
});
