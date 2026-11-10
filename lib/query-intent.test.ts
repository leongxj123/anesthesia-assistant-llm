import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildSkipLitFollowUpNote,
  extractTargetCharLimit,
  shouldSkipLiteratureSearch,
} from './query-intent';

describe('shouldSkipLiteratureSearch', () => {
  it('does not skip first round', () => {
    assert.equal(shouldSkipLiteratureSearch('COPD 患者拟行肺叶切除', false), false);
  });

  it('skips summarize-to-N-chars follow-up', () => {
    assert.equal(shouldSkipLiteratureSearch('总结为100字的会诊意见', true), true);
  });

  it('skips rewrite follow-up', () => {
    assert.equal(shouldSkipLiteratureSearch('请概括一下要点', true), true);
  });

  it('skips current-opinion meta follow-up', () => {
    assert.equal(shouldSkipLiteratureSearch('所以当前的会诊意见是什么', true), true);
    assert.equal(shouldSkipLiteratureSearch('给出最终意见', true), true);
  });

  it('does not skip clinical follow-up', () => {
    assert.equal(
      shouldSkipLiteratureSearch('若术后出现高碳酸血症，NIV 参数如何调整？', true),
      false
    );
  });

  it('extracts char limit and notes it', () => {
    assert.equal(extractTargetCharLimit('总结为100字的会诊意见'), 100);
    const note = buildSkipLitFollowUpNote('总结为100字的会诊意见');
    assert.match(note, /约 100 字/);
  });
});
