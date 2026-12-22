import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Citation } from './types';
import {
  extractClaimAnchors,
  groundCitationMarkers,
  locateCitationPassage,
  isClaimGroundedInCitation,
} from './citation-grounding';

describe('extractClaimAnchors', () => {
  it('picks percents and ranges', () => {
    const a = extractClaimAnchors('死亡率曾高达24%~50%，规范后降至0~2.9%');
    assert.ok(a.some((x) => x.includes('24')));
    assert.ok(a.some((x) => x.includes('50') || x.includes('2.9')));
  });
});

describe('isClaimGroundedInCitation', () => {
  it('rejects when specific numbers are absent from snippet', () => {
    const cite: Citation = {
      title: 'Anesthetic Considerations on Adrenal Gland Surgery',
      snippet: 'Table 4. Sensitivity and Specificity of Pheochromocytoma Diagnosing Tests',
      link: 'https://ex.com/5',
      source: 'deepseek',
    };
    const claim =
      '嗜铬细胞瘤未充分α阻滞时围术期死亡率曾高达24%~50%，规范准备后降至0~2.9%';
    assert.equal(isClaimGroundedInCitation(claim, cite), false);
  });

  it('accepts when numbers and topic appear in snippet', () => {
    const cite: Citation = {
      title: 'Perioperative management of pheochromocytoma',
      snippet:
        'Without adequate alpha blockade mortality was reported as high as 24% to 50%; with preparation it fell to 0-2.9%.',
      link: 'https://ex.com/ok',
      source: 'pubmed',
    };
    const claim = '未充分α阻滞时死亡率曾高达24%~50%，规范准备后降至0~2.9%';
    assert.equal(isClaimGroundedInCitation(claim, cite), true);
  });

  it('keeps topic-matched cite when claim mixes patient numbers absent from snippet', () => {
    const cite: Citation = {
      title: '肺癌围术期肺康复训练中国专家共识',
      snippet:
        '合并高龄、COPD等高危因素的肺癌手术患者，围术期均应行个体化肺康复训练；术前肺康复可减少并发症。',
      link: 'https://ex.com/rehab',
      source: 'deepseek',
    };
    // 72岁 / 45%pred 来自病例，摘录没有；但肺康复+COPD+肺癌主题足够
    const claim =
      '72岁COPD肺癌患者建议术前肺康复训练以减少围术期肺部并发症，弥散45%pred需个体化评估';
    assert.equal(isClaimGroundedInCitation(claim, cite), true);
  });

  it('requires a stated time window even when title and topic match across languages', () => {
    const cite: Citation = {
      title:
        'Pheochromocytoma Across the Perioperative Course: Current Concepts and Clinical Management',
      snippet:
        'Postoperative hypotension is another important complication that may occur after surgery.',
      link: 'https://ex.com/pheo',
      source: 'deepseek',
    };
    const claim = '嗜铬细胞瘤切除后低血压通常在24–48h内缓解，需术后密切监护';
    assert.equal(isClaimGroundedInCitation(claim, cite), false);
    assert.equal(isClaimGroundedInCitation(claim, { ...cite, abstract: 'Time window of 24 to 48 hours.' }), false);
    assert.equal(isClaimGroundedInCitation(claim, { ...cite, abstract: 'Pheochromocytoma: hypotension lasted 24 to 48 hours.' }), true);
  });

  it('does not infer a numeric claim from a title, partial number, mismatched unit or different range', () => {
    const cite = { title: 'Sample study of mortality', link: 'https://example.org/1' };
    const claim = '死亡率为2%';
    for (const snippet of ['', 'Mortality measured 12%', 'Mortality measured 2 hours']) {
      assert.equal(isClaimGroundedInCitation(claim, { ...cite, snippet }), false);
    }
    assert.equal(isClaimGroundedInCitation(claim, { ...cite, abstract: 'Mortality measured 2%.' }), true);
    assert.equal(isClaimGroundedInCitation('死亡率为2–4%', { ...cite, abstract: 'Mortality measured 2–14%.' }), false);
  });

  it('locates verbatim sentences, keeps denominators and does not splice numbers across outcomes', () => {
    const c = { title: 'Mortality and recovery', link: 'https://example.org',
      abstract: 'Recovery was assessed. Mortality was 2%. Readmission was 5%.' };
    assert.equal(locateCitationPassage('死亡率为2%', c), 'Mortality was 2%.');
    assert.equal(locateCitationPassage('死亡率从2%降至5%', c), null);
    assert.equal(locateCitationPassage('死亡率为5%', c), null);
    const dose = { ...c, abstract: 'Aspirin was given at 2 mg/kg.' };
    assert.equal(isClaimGroundedInCitation('Aspirin 2 mg', dose), false);
    assert.equal(isClaimGroundedInCitation('Aspirin 2 mg/kg', dose), true);
    assert.equal(isClaimGroundedInCitation('1.2 mg/kg aspirin', dose), false);
  });

  it('checks post-sentence markers against the preceding claim', () => {
    const cite = { title: 'Sample study of mortality', link: 'https://example.org/1', abstract: 'Mortality measured 2%.' };
    const original = '死亡率为2%。[参考文献 1]下一条内容。';
    assert.equal(groundCitationMarkers(original, [cite]), original);
  });
});

describe('groundCitationMarkers', () => {
  it('strips ungrounded refs and keeps grounded ones', () => {
    const citations: Citation[] = [
      {
        title: 'Case transfer note',
        snippet: '患者转入泌尿外科完善术前准备',
        link: 'https://a',
        source: 'deepseek',
      },
      {
        title: 'Pheo mortality',
        snippet: 'mortality 24% to 50% fell to 0-2.9% after alpha blockade pheochromocytoma',
        link: 'https://b',
        source: 'pubmed',
      },
    ];
    const text =
      '死亡率24%~50%降至0~2.9%[参考文献 1]；另一句死亡率24%~50%降至0~2.9%[参考文献 2]。';
    const out = groundCitationMarkers(text, citations);
    assert.equal(out.includes('[参考文献 1]'), false);
    assert.equal(out.includes('[参考文献 2]'), true);
  });
});
