import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { METASO_BUDGET_MS, searchMetasoScope } from './metaso-upstream';

function search(signal = new AbortController().signal, budget = METASO_BUDGET_MS) {
  return searchMetasoScope('private-query', 'scholar', 'private-key', signal, Date.now() + budget);
}

describe('Metaso upstream', () => {
  it('recovers after a dropped connection and a 502 with increasing delays', async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
    t.mock.method(Math, 'random', () => 0);
    const logs = t.mock.method(console, 'warn', () => {});
    const times: number[] = [];
    t.mock.method(globalThis, 'fetch', async () => {
      times.push(Date.now());
      if (times.length === 1) throw new TypeError('private-query');
      if (times.length === 2) return new Response('private-key', { status: 502 });
      return Response.json({ scholars: [{ title: 'A', link: 'https://example.org' }] });
    });
    const start = Date.now();
    const result = search();
    await setImmediate();
    t.mock.timers.tick(600);
    await setImmediate();
    t.mock.timers.tick(1200);
    assert.equal((await result).ok, true);
    assert.deepEqual(times.map((time) => time - start), [0, 600, 1800]);
    assert.doesNotMatch(JSON.stringify(logs.mock.calls.map((c) => c.arguments)), /private-/);
  });

  it('honors a Retry-After date and preserves the last HTTP failure', async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100000 });
    t.mock.method(Math, 'random', () => 0);
    const request = t.mock.method(globalThis, 'fetch', async () =>
      new Response(null, {
        status: 503,
        headers: { 'Retry-After': new Date(Date.now() + 3000).toUTCString() },
      })
    );
    const result = search();
    await setImmediate();
    t.mock.timers.tick(2999);
    await setImmediate();
    assert.equal(request.mock.callCount(), 1);
    t.mock.timers.tick(1);
    await setImmediate();
    assert.equal(request.mock.callCount(), 2);
    t.mock.timers.tick(3000);
    const final = await result;
    assert.ok(!final.ok);
    assert.equal(final.status, 503);
    assert.equal(request.mock.callCount(), 3);
  });

  it('times out a stalled body within the remaining budget', async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
    const request = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) =>
      new Response(new ReadableStream({
        start(controller) {
          init.signal!.addEventListener('abort', () => controller.error(init.signal!.reason));
        },
      }))
    );
    const pending = search(undefined, 1500);
    await setImmediate();
    t.mock.timers.tick(1500);
    const result = await pending;
    assert.ok(!result.ok);
    assert.equal(result.status, 504);
    assert.equal(request.mock.callCount(), 1);
  });

  it('does not retry after cancellation during backoff', async (t) => {
    const controller = new AbortController();
    const request = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 502 }));
    const pending = search(controller.signal);
    await setImmediate();
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    assert.equal(request.mock.callCount(), 1);
  });

  it('distinguishes quota errors and malformed success envelopes from zero results', async (t) => {
    const responses = [
      { errCode: 4002, errMsg: '搜索次数已耗尽 private-key', scholars: [] },
      { webpages: [] },
      { message: 'ok', scholars: [null, { title: 'A', link: 'https://example.org', date: 2026 }] },
    ];
    const request = t.mock.method(globalThis, 'fetch', async () => Response.json(responses.shift()));
    const quota = await search();
    assert.ok(!quota.ok);
    assert.equal(quota.status, 402);
    assert.doesNotMatch(quota.error, /private-/);
    const malformed = await search();
    assert.ok(!malformed.ok);
    assert.equal(malformed.status, 502);
    const success = await search();
    assert.ok(success.ok);
    assert.equal(success.citations.length, 1);
    assert.equal(request.mock.callCount(), 3);
  });

  it('recognizes throttling even when HTTP 200 also contains an empty array', async (t) => {
    const request = t.mock.method(globalThis, 'fetch', async () =>
      Response.json({ message: 'too many requests', scholars: [] }, { headers: { 'Retry-After': '90' } })
    );
    const result = await search();
    assert.ok(!result.ok);
    assert.equal(result.status, 429);
    assert.equal(result.upstreamStatus, 200);
    assert.equal(request.mock.callCount(), 1);
  });
});
