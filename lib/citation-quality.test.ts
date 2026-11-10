import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  cleanCitationTitle,
  dedupeCitationsByUrl,
  isJunkCitation,
  normalizeCitationUrl,
} from './citation-quality';
import type { Citation } from './types';

describe('citation-quality', () => {
  it('normalizes hash and cf challenge query', () => {
    const a = normalizeCitationUrl(
      'https://example.com/guide.pdf#page=3&__cf_chl_tk=abc'
    );
    const b = normalizeCitationUrl('https://example.com/guide.pdf');
    assert.equal(a, b);
  });

  it('rejects junk titles and cf links', () => {
    assert.equal(
      isJunkCitation({
        title: 'Pharmacology',
        link: 'https://doi.org/10.1000/x',
        source: 'deepseek',
      }),
      true
    );
    assert.equal(
      isJunkCitation({
        title: '<p style="margin-left:21.3pt">乱码标题内容足够长但含HTML</p>',
        link: 'https://doi.org/10.1000/y',
        source: 'deepseek',
      }),
      true
    );
    assert.equal(
      isJunkCitation({
        title: 'Perioperative management of patients on oral anticoagulants',
        link: 'https://good.example/paper?__cf_chl_tk=1',
        source: 'deepseek',
      }),
      true
    );
  });

  it('cleans and dedupes by normalized url', () => {
    const list: Citation[] = [
      {
        title: '  Perioperative anticoagulation guidance  ',
        link: 'https://ex.com/a.pdf#page=1',
        source: 'metaso',
      },
      {
        title: 'Perioperative anticoagulation guidance copy',
        link: 'https://ex.com/a.pdf#page=9',
        source: 'deepseek',
      },
    ];
    const out = dedupeCitationsByUrl(list);
    assert.equal(out.length, 1);
    assert.equal(cleanCitationTitle('<b>Hi</b> there'), 'Hi there');
  });
});
