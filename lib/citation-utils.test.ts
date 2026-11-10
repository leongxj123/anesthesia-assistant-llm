import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sanitizeCitationMarkers, formatNumberedCitations } from './citation-utils';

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
