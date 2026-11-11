import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyReviewAnnotationsOnly,
  draftWithoutAnnotations,
  isDraftProsePreserved,
} from './draft-stability';
import { annotateFactCheckIssues, type FactCheckIssue } from './reply-fact-check';
import {
  pruneCitationsToReferenced,
  sanitizeEvidenceMarkers,
  trimCitationPoolToMaxReferenced,
} from './citation-utils';
import type { Citation } from './types';

describe('draft stability through review annotation', () => {
  const draft = [
    '## 会诊意见',
    '',
    '嗜铬细胞瘤未充分α阻滞时死亡率曾高达24%~50%，规范准备后降至0~2.9%[参考文献 1]。',
    '切除后低血糖发生率可达43%[来源: 证据不足/未核实]。',
    '目标坐位血压<120/80 mmHg、立位收缩压>90 mmHg[来源: Skill/内置知识（未核对最新版）]。',
    '术后抗凝重启时点与 LMWH 间隔为 ASRA 常规建议[参考文献 9]。',
  ].join('\n');

  const citations: Citation[] = Array.from({ length: 10 }, (_, i) => ({
    title: `Paper ${i + 1}`,
    link: `https://ex.com/${i + 1}`,
    source: 'pubmed' as const,
    snippet:
      i === 0
        ? 'mortality 24% to 50% fell to 0-2.9% after alpha blockade'
        : i === 8
          ? 'ASRA LMWH neuraxial interval recommendations'
          : `unrelated ${i + 1}`,
  }));

  it('annotateFactCheckIssues preserves prose byte-for-byte after stripping marks', () => {
    const issues: FactCheckIssue[] = [
      { quote: '24%~50%', what: '死亡率区间需核对摘录', action: '点开文献核对' },
      { quote: '约百分之四十三', what: '低血糖43%无据', action: '保持证据不足' },
      { quote: '<120/80', what: '血压目标为Skill', action: '核对最新共识' },
    ];
    const cleaned = sanitizeEvidenceMarkers(draft, citations.length);
    const { content } = annotateFactCheckIssues(cleaned, issues);
    assert.equal(isDraftProsePreserved(cleaned, content), true);
    assert.equal(draftWithoutAnnotations(content), cleaned);
    assert.ok(content.includes('⟪'));
  });

  it('review pipeline helper reports preserved=true', () => {
    const issues: FactCheckIssue[] = [
      { quote: '43%', what: '低血糖', action: '核对' },
    ];
    const result = applyReviewAnnotationsOnly(draft, (c) =>
      annotateFactCheckIssues(c, issues).content
    );
    assert.equal(result.preserved, true);
  });

  it('detects real rewrites as not preserved', () => {
    assert.equal(
      isDraftProsePreserved(draft, draft.replace('43%', '40%')),
      false
    );
  });

  it('post-generate finalize must not remap [参考文献 9] to [参考文献 2]', () => {
    const cleaned = sanitizeEvidenceMarkers(draft, citations.length);
    const issues: FactCheckIssue[] = [
      { quote: 'ASRA', what: '间隔建议需核对', action: '点开文献' },
    ];
    const annotated = annotateFactCheckIssues(cleaned, issues).content;
    assert.equal(isDraftProsePreserved(cleaned, annotated), true);

    const pruned = pruneCitationsToReferenced(annotated, citations);
    assert.equal(draftWithoutAnnotations(pruned.content), cleaned);
    assert.ok(pruned.content.includes('[参考文献 9]'));
    assert.ok(pruned.content.includes('[参考文献 1]'));
    assert.deepEqual(pruned.refNumbers, [1, 9]);

    const kept = trimCitationPoolToMaxReferenced(pruned.content, citations);
    assert.equal(kept.length, 9);
    assert.equal(kept[8].title, 'Paper 9');
  });
});
