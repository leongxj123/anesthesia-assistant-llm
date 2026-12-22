import assert from 'node:assert/strict';
import { it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { POST as search } from '../app/api/deepseek-search/route';
import { POST as fetchPage } from '../app/api/deepseek-fetch/route';
import { POST as chat } from '../app/api/chat/route';
import { POST as plan } from '../app/api/tool-round/route';

function request(signal?: AbortSignal) {
  return new Request('http://localhost/api/test', {
    method: 'POST',
    body: JSON.stringify({
      apiKey: 'test-key', query: 'test', url: 'https://example.com', messages: [{ role: 'user', content: 'test' }],
    }),
    signal,
  });
}

it('distinguishes a real empty search from malformed and failed responses', async (t) => {
  const responses = [
    { results: [] }, {}, { error: 'sensitive details', results: [] }, { results: [null] },
    { results: [null, { title: 'Valid title', url: 'https://example.org', summary: 'abstract' }] },
  ];
  t.mock.method(globalThis, 'fetch', async () => Response.json(responses.shift()));
  const empty = await search(request());
  assert.equal(empty.status, 200);
  assert.deepEqual((await empty.json()).articles, []);
  for (let i = 0; i < 3; i++) {
    const invalid = await search(request());
    assert.equal(invalid.status, 502);
    assert.doesNotMatch(await invalid.text(), /sensitive/);
  }
  const mixed = await search(request());
  const data = await mixed.json();
  assert.equal(data.articles.length, 1);
  assert.equal(data.articles[0].snippet, 'abstract');
});

it('rejects blank fetch bodies and empty planning messages', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ content: ' ', choices: [] }));
  assert.equal((await fetchPage(request())).status, 502);
  assert.equal((await plan(request())).status, 502);
});

it('preserves HTTP errors without exposing upstream data', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('sensitive details', { status: 403 }));
  for (const route of [search, fetchPage, plan, chat]) {
    const response = await route(request());
    assert.equal(response.status, 403);
    assert.doesNotMatch(await response.text(), /sensitive|test-key/);
  }
});

it('aborts reading stalled bodies, distinguishing a user cancellation from a timeout', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit) =>
    new Response(new ReadableStream({
      start(controller) {
        init.signal!.addEventListener('abort', () => controller.error(init.signal!.reason));
      },
    }))
  );
  const user = new AbortController();
  const timeout = search(request());
  const cancelled = fetchPage(request(user.signal));
  await setImmediate();
  user.abort();
  assert.equal((await cancelled).status, 499);
  t.mock.timers.tick(12_000);
  assert.equal((await timeout).status, 504);
});
