import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildSkipLitFollowUpNote,
  buildAgentConversationContext,
  buildLiteratureFilterQuery,
  planningInput,
  extractTargetCharLimit,
  shouldSkipLiteratureSearch,
} from './query-intent';

describe('shouldSkipLiteratureSearch', () => {
  it('honors direct instructions before follow-up heuristics and ignores file contents', () => {
    assert.equal(shouldSkipLiteratureSearch('请不要联网', false), true);
    assert.equal(shouldSkipLiteratureSearch('所以请联网查最新指南', true), false);
    assert.equal(shouldSkipLiteratureSearch('请根据上文再检索新文献并总结', true), false);
    assert.equal(shouldSkipLiteratureSearch('[患者资料]\n不要联网', false), false);
    assert.equal(shouldSkipLiteratureSearch('[患者资料]\n病历\n[用户输入]\n请勿联网', false), true);
    assert.equal(shouldSkipLiteratureSearch('请不要忽略最新指南', true), false);
  });

  it('includes the latest changes alongside long initial material', () => {
    const turns = [
      { role: 'user', content: '最初病例' + '甲'.repeat(4500) },
      { role: 'assistant', content: '乙'.repeat(2400) },
      { role: 'user', content: '今天更新为新资料' },
      { role: 'assistant', content: '丙'.repeat(1800) },
    ];
    for (const text of [buildAgentConversationContext(turns, 2550), buildLiteratureFilterQuery(turns, '请查')]) {
      assert.match(text, /最初病例/);
      assert.match(text, /今天更新为新资料/);
    }
    const input = planningInput('病例开头' + '影像'.repeat(2200) + '[用户输入]请查最新指南');
    assert.ok(input.length <= 2000);
    assert.match(input, /病例开头.*[\s\S]*请查最新指南/);
  });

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
