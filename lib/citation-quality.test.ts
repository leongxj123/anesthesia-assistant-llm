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

  it('does not present a title as an abstract', () => {
    const [c] = enrichCitationSnippets([
      {
        title: 'Pheochromocytoma perioperative hypotension management review',
        link: 'https://ex.com/p',
        source: 'deepseek',
        snippet: '',
      },
    ]);
    assert.equal(c.snippet, undefined);
    assert.deepEqual(enrichCitationSnippets([c]), [c]);
  });

  it('preserves URL identifiers and case while dropping tracking parameters', () => {
    const key = normalizeCitationUrl('https://EXAMPLE.org/article?utm_medium=x&lang=en&id=ABC#page=1');
    assert.equal(key, normalizeCitationUrl('https://example.org/article?id=ABC&lang=en'));
    assert.notEqual(key, normalizeCitationUrl('https://example.org/article?id=abc&lang=en'));
    assert.notEqual(normalizeCitationUrl('https://ex.com/#!/a'), normalizeCitationUrl('https://ex.com/#!/b'));
    assert.notEqual(normalizeCitationUrl('https://ex.com/X'), normalizeCitationUrl('https://ex.com/x'));
  });

  it('joins PMID and DOI aliases without losing the abstract or conflating conflicting PMIDs', () => {
    const title = 'Complete article title';
    const rows = dedupeCitationsByUrl([
      { title, link: 'https://doi.org/10.1000%2FX' },
      { title, link: 'https://pubmed.ncbi.nlm.nih.gov/123/' },
      { title, link: 'https://publisher.org/?id=X', doi: 'doi: 10.1000/x', pmid: '123', abstract: 'A' },
      { title, link: 'https://publisher.org/?id=Y', doi: '10.1000/x', pmid: '456' },
    ]);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].abstract, 'A');
    assert.equal(rows[0].doi, '10.1000/x');
    assert.equal(rows[1].pmid, '456');
  });

  it('enriches already numbered citations without reordering or exceeding the limit', () => {
    const fixed = { title: 'Published report title', link: 'https://doi.org/10.1000/p' };
    const rows = appendCitationsPreserveOrder([fixed], [
      { title: 'More complete report title', link: 'https://pubmed.ncbi.nlm.nih.gov/7/', doi: '10.1000/P', abstract: 'Example' },
    ], 1);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].link, fixed.link);
    assert.equal(rows[0].pmid, '7');
    assert.equal(rows[0].abstract, 'Example');
  });

  it('keeps an article and its associated video separate even when they share a landing page', () => {
    const article: Citation = { title: 'Article title', link: 'https://example.org/article' };
    const mixed = dedupeCitationsByUrl([article, { ...article, metasoScope: 'video' }]);
    assert.equal(mixed.length, 2);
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
