import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  sanitizeCitationMarkers,
  sanitizeSourceMarkers,
  sanitizeEvidenceMarkers,
  formatNumberedCitations,
  formatCitationSnippetForDisplay,
  displayCitationTitle,
  extractCitedRefIndices,
  pruneCitationsToReferenced,
} from './citation-utils';

describe('sanitizeCitationMarkers', () => {
  it('drops out-of-range indices', () => {
    const out = sanitizeCitationMarkers('建议推迟 [参考文献 2,16] 并观察 [参考文献 14]', 9);
    assert.equal(out.includes('[参考文献 2]'), true);
    assert.equal(out.includes('16'), false);
    assert.equal(out.includes('[参考文献 14]'), false);
  });

  it('removes markers when maxIndex is 0', () => {
    const out = sanitizeCitationMarkers('结论 [参考文献 1,2]', 0);
    assert.equal(out.includes('参考文献'), false);
  });
});

describe('sanitizeSourceMarkers', () => {
  it('normalizes ungrounded and legacy expert labels', () => {
    const out = sanitizeSourceMarkers(
      '停药 [来源: 专家经验] 监测 [来源: 证据不足]',
      false
    );
    assert.equal(out.includes('[来源: 证据不足/未核实]'), true);
    assert.equal(out.includes('[来源: 专家经验]'), false);
  });

  it('downgrades named guideline when no numbered cites', () => {
    const out = sanitizeSourceMarkers('建议 [来源: ESC心房颤动管理指南, 2020]', false);
    assert.equal(out.includes('ESC'), false);
    assert.equal(out.includes('[来源: 证据不足/未核实]'), true);
    assert.equal(out.includes('Skill'), false);
  });

  it('keeps named guideline when numbered cites exist', () => {
    const out = sanitizeSourceMarkers('建议 [来源: ESC心房颤动管理指南, 2020]', true);
    assert.equal(out.includes('ESC心房颤动管理指南, 2020'), true);
  });

  it('rewrites empty or placeholder sources', () => {
    const out = sanitizeSourceMarkers('a [来源: ] b [来源: 未知]', false);
    assert.equal(out.includes('[来源: 证据不足/未核实]'), true);
    assert.equal(out.includes('[来源: ]'), false);
  });
});

describe('sanitizeEvidenceMarkers', () => {
  it('clears fake refs and downgrades guideline when zero cites', () => {
    const out = sanitizeEvidenceMarkers(
      '结论 [参考文献 1] 依据 [来源: 某麻醉指南, 2019]',
      0
    );
    assert.equal(out.includes('参考文献'), false);
    assert.equal(out.includes('[来源: 证据不足/未核实]'), true);
    assert.equal(out.includes('Skill'), false);
  });
});

describe('formatNumberedCitations', () => {
  it('labels metadata-only records and preserves abstract conclusions and identifiers', () => {
    const items = formatNumberedCitations([
      { title: 'Metadata only', link: 'https://ex.org/a', snippet: 'Metadata only' },
      { title: 'Full record', link: 'https://ex.org/b', source: 'pubmed', date: '2023', pmid: '421',
        doi: '10.1000/abc', publicationTypes: ['Systematic Review'], abstract: 'Start ' + 'x'.repeat(1700) + ' Conclusion' },
    ]);
    assert.match(items, /未获取摘要。不得据此推断具体数值/);
    assert.match(items, /2023.*Systematic Review.*PMID 421.*DOI 10.1000\/abc/);
    assert.match(items, /Start.*中间省略.*Conclusion/);
  });

  it('numbers from 1', () => {
    const text = formatNumberedCitations([
      { title: 'A', link: 'https://a', source: 'pubmed' },
      { title: 'B', link: 'https://b', source: 'metaso' },
    ]);
    assert.equal(text.startsWith('[1]'), true);
    assert.equal(text.includes('[2]'), true);
  });
});

describe('formatCitationSnippetForDisplay', () => {
  it('strips latex math wrappers', () => {
    const out = formatCitationSnippetForDisplay(
      '直径\\(5\\mathrm{cm}\\) 或 \\(\\geq 5\\mathrm{cm}\\)，约\\(10\\% \\sim 20\\%\\)'
    );
    assert.equal(out.includes('\\('), false);
    assert.equal(out.includes('\\mathrm'), false);
    assert.match(out, /5\s*cm/);
    assert.match(out, /≥/);
    assert.match(out, /10%\s*~\s*20%/);
  });

  it('breaks inline markdown headings', () => {
    const out = formatCitationSnippetForDisplay('前文## 1 相关定义 后文');
    assert.match(out, /\n\n## 1 相关定义/);
  });
});

describe('displayCitationTitle', () => {
  it('falls back to journal for fragment titles', () => {
    const title = displayCitationTitle({
      title: '（每天2次），9月26日加量至10 mg（每天3次），',
      journal: '协和医学杂志',
      link: 'https://example.com',
      source: 'deepseek',
    });
    assert.equal(title, '协和医学杂志');
  });
});

describe('pruneCitationsToReferenced', () => {
  const pool = [1, 2, 3, 4, 5].map((n) => ({
    title: `Paper ${n}`,
    link: `https://ex.com/${n}`,
    source: 'pubmed' as const,
  }));

  it('extracts cited indices', () => {
    assert.deepEqual(extractCitedRefIndices('见[参考文献 3]与[参考文献 1,5]'), [1, 3, 5]);
  });

  it('keeps only used cites and remaps body to dense 1..k', () => {
    const body = '风险[参考文献 3]；扩容[参考文献 5]；另见[参考文献 3]';
    const { content, citations, refNumbers } = pruneCitationsToReferenced(body, pool);
    assert.equal(citations.length, 2);
    assert.equal(citations[0].title, 'Paper 3');
    assert.equal(citations[1].title, 'Paper 5');
    assert.deepEqual(refNumbers, [1, 2]);
    assert.equal(content.includes('[参考文献 1]'), true);
    assert.equal(content.includes('[参考文献 2]'), true);
    assert.equal(content.includes('[参考文献 3]'), false);
    assert.equal(content.includes('[参考文献 5]'), false);
  });

  it('drops unused appendix when body cites nothing', () => {
    const { content, citations, refNumbers } = pruneCitationsToReferenced(
      '仅 Skill [来源: Skill/内置知识]',
      pool
    );
    assert.equal(citations.length, 0);
    assert.deepEqual(refNumbers, []);
    assert.equal(content.includes('参考文献'), false);
  });
});
