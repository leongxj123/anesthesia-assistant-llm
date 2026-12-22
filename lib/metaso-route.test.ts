import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { POST } from '../app/api/search/route';
import { createMetasoSearch } from './agent-tools';
import type { Citation } from './types';

const query = '测试查询-高血压手术';
const apiKey = 'test-key-never-return';
const hit = { title: '测试文献', link: 'https://example.com/paper' };

function search(options: { scopes?: string[]; multiQuery?: boolean } = {}, signal?: AbortSignal) {
  return POST(
    new Request('http://localhost/api/search', {
      method: 'POST',
      body: JSON.stringify({ apiKey, query, ...options }),
      signal,
    })
  );
}

function upstreamError(status: number) {
  return new Response(`private-upstream-text ${query} ${apiKey}`, { status });
}

function assertRedacted(body: unknown) {
  for (const value of [apiKey, query, 'private-upstream-text']) {
    assert.ok(!JSON.stringify(body).includes(value));
  }
}

describe('POST /api/search', () => {
  it('limits concurrency to two and deduplicates links within each scope', async (t) => {
    let pending = 0;
    let peak = 0;
    const fetchMock = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
      const { scope } = JSON.parse(String(init.body));
      peak = Math.max(peak, ++pending);
      await new Promise<void>((resolve) => setImmediate(resolve));
      pending--;
      return Response.json({ [scope + 's']: [hit] });
    });

    const res = await search({ multiQuery: true });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(peak, 2);
    assert.equal(fetchMock.mock.callCount(), 6);
    assert.equal(data.jobCount, 6);
    assert.equal(data.okCount, 6);
    assert.deepEqual(data.scopes, ['scholar', 'document']);
    assert.deepEqual(data.citations.map((c: Citation) => c.metasoScope), data.scopes);
  });

  it('keeps document results and reports a redacted warning when scholar fails', async (t) => {
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) =>
      JSON.parse(String(init.body)).scope === 'scholar'
        ? upstreamError(403)
        : Response.json({ documents: [hit] })
    );
    const res = await search();
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.okCount, 1);
    assert.deepEqual(data.scopeHits, { document: 1 });
    assert.equal(data.citations[0].link, hit.link);
    assert.match(data.content, /测试文献/);
    assert.match(data.warnings[0], /学术/);
    assertRedacted(data);
  });

  it('preserves authentication failures without exposing upstream text', async (t) => {
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => upstreamError(401));
    const res = await search();
    const data = await res.json();
    assert.equal(res.status, 401);
    assert.equal(fetchMock.mock.callCount(), 2);
    assert.equal(typeof data.error, 'string');
    assert.equal(data.details.length, 2);
    assert.match(data.details.join(' '), /学术/);
    assert.match(data.details.join(' '), /文库/);
    assertRedacted(data);
  });

  it('returns 429 without retrying inside a long Retry-After window', async (t) => {
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
      const response = upstreamError(429);
      response.headers.set('Retry-After', '120');
      return response;
    });
    const res = await search({ scopes: ['scholar'] });
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('Retry-After'), '120');
    assert.equal(fetchMock.mock.callCount(), 1);
    assertRedacted(await res.json());
  });

  it('accepts a valid empty scholar response', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ scholars: [] }));
    const res = await search({ scopes: ['scholar'] });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.okCount, 1);
    assert.deepEqual(data.scopeHits, { scholar: 0 });
    assert.deepEqual(data.citations, []);
    assert.equal(data.content, '');
  });

  it('returns 499 without starting work for a cancelled request', async (t) => {
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => Response.json({ scholars: [] }));
    const res = await search({ scopes: ['scholar'] }, AbortSignal.abort());
    assert.equal(res.status, 499);
    assert.equal(fetchMock.mock.callCount(), 0);
  });
});

it('honors scope-specific cooldowns across searches and fills only missing scopes later', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const requests: string[][] = [];
  let limited = true;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init.body));
    if (url === '/api/search') {
      requests.push(body.scopes);
      return POST(new Request('http://localhost/api/search', init));
    }
    if (body.scope === 'scholar' && limited) {
      return new Response(null, { status: 429, headers: { 'Retry-After': '120' } });
    }
    return Response.json({ [body.scope + 's']: [hit] });
  });
  const metaso = createMetasoSearch({
    scopes: ['scholar', 'document'], apiKey, signal: new AbortController().signal, onNotice: () => {},
  });
  const first = await metaso('test1');
  assert.match(first.warnings![0], /学术/);
  assert.equal(first.citations.length, 1);
  const other = await metaso('test2');
  assert.match(other.warnings![0], /429/);
  assert.equal(other.citations.length, 1);
  const repeated = await metaso(' test1 ');
  assert.equal(repeated.cached, true);
  assert.deepEqual(requests, [['scholar', 'document'], ['document']]);
  limited = false;
  t.mock.timers.tick(120_000);
  const completed = await metaso('test1');
  assert.deepEqual(completed.citations.map((c) => c.metasoScope), ['scholar', 'document']);
  assert.deepEqual(completed.warnings, []);
  assert.deepEqual((await metaso('test1')).citations, completed.citations);
  assert.deepEqual(requests, [['scholar', 'document'], ['document'], ['scholar']]);
});

it('skips queued multi-query requests for the limited scope only', async (t) => {
  const sent: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const { scope } = JSON.parse(String(init.body));
    sent.push(scope);
    return scope === 'scholar'
      ? new Response(null, { status: 429, headers: { 'Retry-After': '90' } })
      : Response.json({ documents: [hit] });
  });
  const result = await search({ multiQuery: true });
  const data = await result.json();
  assert.deepEqual(sent, ['scholar', 'document', 'document', 'document']);
  assert.equal(data.okCount, 3);
  assert.deepEqual(data.cooldowns, [{ scope: 'scholar', seconds: 90, status: 429 }]);
  assert.equal(data.warnings.length, 1);
});
