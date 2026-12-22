import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { POST } from '../app/api/pubmed/route';
import { parsePubMedRecords } from './pubmed';

function request(signal?: AbortSignal) {
  return new Request('https://example.org/api/pubmed', {
    method: 'POST',
    body: JSON.stringify({ query: 'private-test-term', maxResults: 99 }),
    signal,
  });
}

const record = [
  'PMID- 102',
  'DP  - 2023 Jul',
  'TI  - A structured',
  '      sample title.',
  'AB  - INTRODUCTION: Start.',
  '      RESULTS: An example follows.',
  '      CONCLUSIONS: End.',
  'AU  - Smith J',
  'AU  - Li A',
  'PT  - Journal Article',
  'PT  - Systematic Review',
  'JT  - Sample Journal',
  'AID - 123456 [pii]',
  'LID - 10.1000/Sample [doi]',
].join('\r\n');

describe('PubMed', () => {
  it('parses wrapped text, repeated tags and multiple records without crossing PMID boundaries', () => {
    const entries = parsePubMedRecords(record + '\n\nPMID- 104\nTI  - Another title\nAU  - Lee S');
    const first = entries.get('102')!;
    assert.equal(first.title, 'A structured sample title.');
    assert.equal(first.date, '2023 Jul');
    assert.equal(first.doi, '10.1000/sample');
    assert.deepEqual(first.authors, ['Smith J', 'Li A']);
    assert.deepEqual(first.publicationTypes, ['Journal Article', 'Systematic Review']);
    assert.equal(first.abstract, 'INTRODUCTION: Start. RESULTS: An example follows. CONCLUSIONS: End.');
    assert.equal(first.snippet, first.abstract);
    assert.equal(entries.get('104')?.abstract, undefined);
    assert.equal(entries.get('104')?.doi, undefined);
  });

  it('batches records and supplements only missing IDs in search order', async (t) => {
    const calls: string[] = [];
    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      calls.push(url);
      if (url.includes('esearch.fcgi')) {
        const body = new URLSearchParams(String(init.body));
        assert.equal(body.get('retmax'), '20');
        assert.equal(body.get('term'), 'private-test-term');
        return Response.json({ esearchresult: { idlist: ['103', '102', '103'] } });
      }
      if (url.includes('efetch.fcgi')) return new Response(record);
      return Response.json({ result: {
        103: {
          title: 'Additional item', pubdate: '2022', pubtype: ['Review'],
          authors: [{ name: 'X' }], articleids: [{ idtype: 'doi', value: '10.1000/Other' }],
        },
      } });
    });
    const res = await POST(request());
    assert.equal(res.status, 200);
    const result = await res.json();
    assert.equal(calls.length, 3);
    assert.ok(calls.every((url) => !url.includes('private-test-term')));
    assert.match(calls[1], /efetch.*medline.*id=103,102$/);
    assert.match(calls[2], /esummary.*id=103$/);
    const [a, b] = result.articles;
    assert.equal(a.pmid, '103');
    assert.equal(a.doi, '10.1000/other');
    assert.equal(a.snippet, undefined);
    assert.deepEqual(a.publicationTypes, ['Review']);
    assert.equal(b.pmid, '102');
    assert.match(b.abstract, /CONCLUSIONS/);
    assert.match(result.warnings[0], /书目/);
  });

  it('retains metadata when the EFetch call fails', async (t) => {
    t.mock.method(globalThis, 'fetch', async (url: string) => {
      if (url.includes('esearch')) return Response.json({ esearchresult: { idlist: ['102'] } });
      if (url.includes('efetch')) return new Response('private upstream', { status: 503 });
      return Response.json({ result: { 102: { title: 'Metadata only' } } });
    });
    const res = await POST(request());
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.articles[0].title, 'Metadata only');
    assert.equal(data.articles[0].abstract, undefined);
    assert.doesNotMatch(JSON.stringify(data), /private/);
  });

  it('keeps partial records if the summary fallback also fails', async (t) => {
    t.mock.method(globalThis, 'fetch', async (url: string) => {
      if (url.includes('esearch')) return Response.json({ esearchresult: { idlist: ['102', '103'] } });
      if (url.includes('efetch')) return new Response(record);
      throw new TypeError('private upstream');
    });
    const res = await POST(request());
    const result = await res.json();
    assert.equal(res.status, 200);
    assert.equal(result.articles.length, 1);
    assert.equal(result.articles[0].pmid, '102');
    assert.match(result.warnings[0], /部分/);
  });

  it('distinguishes malformed search responses from no results', async (t) => {
    const responses = [{ esearchresult: { idlist: [] } }, { error: 'private upstream' }];
    t.mock.method(globalThis, 'fetch', async () => Response.json(responses.shift()));
    assert.deepEqual(await (await POST(request())).json(), { articles: [] });
    const bad = await POST(request());
    assert.equal(bad.status, 502);
    assert.doesNotMatch(await bad.text(), /private/);
  });

  it('honors cancellation before starting or while reading a record, without a fallback', async (t) => {
    const controller = new AbortController();
    const mock = t.mock.method(globalThis, 'fetch', async (url: string) => {
      if (url.includes('esearch')) return Response.json({ esearchresult: { idlist: ['102'] } });
      controller.abort();
      return new Response(record);
    });
    assert.equal((await POST(request(AbortSignal.abort()))).status, 499);
    assert.equal(mock.mock.callCount(), 0);
    assert.equal((await POST(request(controller.signal))).status, 499);
    assert.equal(mock.mock.callCount(), 2);
  });
});
