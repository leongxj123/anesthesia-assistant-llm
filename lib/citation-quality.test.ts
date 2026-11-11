import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  appendCitationsPreserveOrder,
  cleanCitationTitle,
  dedupeCitationsByUrl,
  enrichCitationSnippets,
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

  it('enrichCitationSnippets fills empty snippet from title', () => {
    const [c] = enrichCitationSnippets([
      {
        title: 'Pheochromocytoma perioperative hypotension management review',
        link: 'https://ex.com/p',
        source: 'deepseek',
        snippet: '',
      },
    ]);
    assert.ok((c.snippet || '').includes('Pheochromocytoma'));
  });

  it('allows short Metaso document/image/video titles', () => {
    assert.equal(
      isJunkCitation({
        title: '气管插管',
        link: 'https://cdn.ex.com/a.jpg',
        source: 'metaso',
        metasoScope: 'image',
      }),
      false
    );
    assert.equal(
      isJunkCitation({
        title: '气管插管术',
        link: 'https://ex.com/a.pdf',
        source: 'metaso',
        metasoScope: 'document',
      }),
      false
    );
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

  it('appendCitationsPreserveOrder keeps existing indices stable', () => {
    const existing: Citation[] = [
      {
        title: 'First paper on pheochromocytoma anesthesia',
        link: 'https://ex.com/1',
        source: 'pubmed',
      },
      {
        title: 'Second paper on volume expansion preoperative',
        link: 'https://ex.com/2',
        source: 'metaso',
      },
    ];
    const incoming: Citation[] = [
      {
        title: 'Second paper on volume expansion preoperative',
        link: 'https://ex.com/2#frag',
        source: 'metaso',
      },
      {
        title: 'Third paper about intraoperative hypertension management',
        link: 'https://ex.com/3',
        source: 'pubmed',
      },
    ];
    const out = appendCitationsPreserveOrder(existing, incoming, 16);
    assert.equal(out.length, 3);
    assert.equal(out[0].link, 'https://ex.com/1');
    assert.equal(out[1].link, 'https://ex.com/2');
    assert.equal(out[2].link, 'https://ex.com/3');
  });
});
