import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Citation } from './types';
import {
  extractClaimAnchors,
  groundCitationMarkers,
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

  it('grounds Chinese pheochromocytoma claim against English title/snippet', () => {
    const cite: Citation = {
      title:
        'Pheochromocytoma Across the Perioperative Course: Current Concepts and Clinical Management',
      snippet:
        'Postoperative hypotension is another important complication that may occur after surgery.',
      link: 'https://ex.com/pheo',
      source: 'deepseek',
    };
    const claim = '嗜铬细胞瘤切除后低血压通常在24–48h内缓解，需术后密切监护';
    assert.equal(isClaimGroundedInCitation(claim, cite), true);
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
