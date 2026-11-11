import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  sanitizeCitationMarkers,
  sanitizeSourceMarkers,
  sanitizeEvidenceMarkers,
  formatNumberedCitations,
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
  it('keeps soft labels', () => {
    const out = sanitizeSourceMarkers('停药 [来源: 专家经验]', false);
    assert.equal(out.includes('[来源: 专家经验]'), true);
  });

  it('downgrades named guideline when no numbered cites', () => {
    const out = sanitizeSourceMarkers('建议 [来源: ESC心房颤动管理指南, 2020]', false);
    assert.equal(out.includes('ESC'), false);
    assert.equal(out.includes('[来源: Skill/内置知识（未核对最新版）]'), true);
  });

  it('keeps named guideline when numbered cites exist', () => {
    const out = sanitizeSourceMarkers('建议 [来源: ESC心房颤动管理指南, 2020]', true);
    assert.equal(out.includes('ESC心房颤动管理指南, 2020'), true);
  });

  it('rewrites empty or placeholder sources', () => {
    const out = sanitizeSourceMarkers('a [来源: ] b [来源: 未知]', false);
    assert.equal(out.includes('[来源: 专家经验]'), true);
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
    assert.equal(out.includes('[来源: Skill/内置知识（未核对最新版）]'), true);
  });
});

describe('formatNumberedCitations', () => {
  it('numbers from 1', () => {
    const text = formatNumberedCitations([
      { title: 'A', link: 'https://a', source: 'pubmed' },
      { title: 'B', link: 'https://b', source: 'metaso' },
    ]);
    assert.equal(text.startsWith('[1]'), true);
    assert.equal(text.includes('[2]'), true);
  });
});
