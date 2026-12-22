import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { filterRelevantCitations } from './relevance-filter';
import type { Citation } from './types';

const caseText =
  '患者女72岁拟行右上肺叶切除 COPD 肺功能 FEV1 DLCO 低，请给出麻醉会诊意见';

describe('filterRelevantCitations', () => {
  it('supports English-only searches, record IDs, and terms only found in the abstract', () => {
    const result = filterRelevantCitations([
      { title: 'Comparison of two methods', link: 'https://ex.com/article?id=1', abstract: 'The study examined lobectomy.' },
      { title: 'Case series on lobectomy', link: 'https://ex.com/article?id=2' },
      { title: 'Comparison of two groups', link: 'https://ex.com/article?id=3', journal: 'Lobectomy' },
    ], 'lobectomy review');
    assert.equal(result.length, 2);
    assert.match(result[0].link, /id=1/);
  });

  it('does not match short abbreviations buried within unrelated words', () => {
    const rows = [{ title: 'Perioperative anesthesia safety', link: 'https://ex.com/test' }];
    assert.deepEqual(filterRelevantCitations(rows, '房颤 AF'), []);
    assert.deepEqual(filterRelevantCitations(rows, '肺栓塞 PE'), []);
  });

  it('keeps lung/COPD related and drops antiplatelet when unrelated', () => {
    const citations: Citation[] = [
      {
        title: 'Preoperative pulmonary function assessment for lung resection',
        link: 'https://pubmed.ncbi.nlm.nih.gov/1',
        source: 'pubmed',
        snippet: 'FEV1 DLCO lobectomy COPD',
      },
      {
        title: 'Perioperative Management of Antiplatelet and Anticoagulation Therapy',
        link: 'https://doi.org/10.1000/antiplatelet',
        source: 'metaso',
      },
      {
        title: 'Role of surgical setting in abdominal surgery pulmonary complications',
        link: 'https://doi.org/10.1000/abd',
        source: 'metaso',
      },
      {
        title: 'OSA patient safety advisory plastic surgery',
        link: 'https://journals-lww-com.libproxy.ucl.ac.uk/x',
        source: 'deepseek',
      },
    ];
    const out = filterRelevantCitations(citations, caseText, 10);
    assert.equal(out.some((c) => /pulmonary function|FEV1|lobectomy|COPD/i.test(c.title + (c.snippet || ''))), true);
    assert.equal(out.some((c) => /Antiplatelet/i.test(c.title)), false);
    assert.equal(out.some((c) => /abdominal/i.test(c.title)), false);
    assert.equal(out.some((c) => /libproxy/i.test(c.link || '')), false);
  });

  it('drops documentation consensus and short junk when unrelated', () => {
    const citations: Citation[] = [
      {
        title: '日间手术病历书写规范专家共识（2024版）',
        link: 'https://doi.org/10.1000/doc',
        source: 'metaso',
        snippet: '病历书写 文书规范',
      },
      {
        title: 'Pharmacology',
        link: 'https://doi.org/10.1000/pharm',
        source: 'deepseek',
      },
      {
        title: 'COPD and lung resection perioperative anesthesia management review',
        link: 'https://pubmed.ncbi.nlm.nih.gov/999',
        source: 'pubmed',
        snippet: 'COPD lobectomy anesthesia FEV1',
      },
    ];
    const out = filterRelevantCitations(citations, caseText, 10);
    assert.equal(out.some((c) => /病历书写|文书/.test(c.title)), false);
    assert.equal(out.some((c) => /Pharmacology/i.test(c.title)), false);
    assert.equal(out.some((c) => /COPD|lobectomy/i.test(c.title)), true);
  });

  it('returns empty when query has no extractable terms (fail-closed)', () => {
    const citations: Citation[] = [
      {
        title: 'Random perioperative anesthesia review',
        link: 'https://example.com/x',
        source: 'deepseek',
        snippet: 'general notes',
      },
    ];
    const out = filterRelevantCitations(citations, '???', 10);
    assert.equal(out.length, 0);
  });

  it('when relevance is close, prefers higher source weight (metaso > pubmed > deepseek)', () => {
    const citations: Citation[] = [
      {
        title: 'COPD lobectomy anesthesia perioperative FEV1 management',
        link: 'https://example.com/ds',
        source: 'deepseek',
        snippet: 'COPD lobectomy anesthesia FEV1',
      },
      {
        title: 'COPD lobectomy anesthesia perioperative FEV1 review',
        link: 'https://pubmed.ncbi.nlm.nih.gov/111',
        source: 'pubmed',
        snippet: 'COPD lobectomy anesthesia FEV1',
      },
      {
        title: 'COPD 肺叶切除围术期麻醉管理 FEV1',
        link: 'https://example.com/metaso',
        source: 'metaso',
        snippet: 'COPD 肺叶 lobectomy anesthesia FEV1',
      },
    ];
    const out = filterRelevantCitations(citations, caseText, 10, {
      metaso: 3,
      pubmed: 2,
      deepseek: 1,
    });
    assert.ok(out.length >= 2);
    assert.equal(out[0].source, 'metaso');
    const sources = out.map((c) => c.source);
    const mi = sources.indexOf('metaso');
    const pi = sources.indexOf('pubmed');
    const di = sources.indexOf('deepseek');
    if (mi >= 0 && pi >= 0) assert.ok(mi < pi);
    if (pi >= 0 && di >= 0) assert.ok(pi < di);
  });
});
