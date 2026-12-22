import assert from 'node:assert/strict';
import { it, type TestContext } from 'node:test';
import type { ToolCall, ToolExecutor } from './agent-tools';
import { runSearchAgent } from './run-search-agent';

function call(id: string, query: string, name = 'metaso_scholar_search'): ToolCall {
  return { id, function: { name, arguments: JSON.stringify({ query }) } };
}

function mockRounds(t: TestContext, ...rounds: ToolCall[][]) {
  const requests: { role: string; tool_call_id?: string; content: string }[][] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, '/api/tool-round');
    requests.push(JSON.parse(String(init.body)).messages);
    const calls = rounds.shift();
    return Response.json({ message: calls ? { tool_calls: calls } : { content: '完成' } });
  });
  return requests;
}

function run(executor: Partial<ToolExecutor>, signal?: AbortSignal) {
  return runSearchAgent({
    userInput: '测试',
    sources: ['metaso', 'pubmed'],
    signal,
    executor: {
      pubmedSearch: async () => [],
      deepseekFetch: async () => null,
      deepseekSearch: async () => [],
      metasoSearch: async () => ({ content: '', citations: [] }),
      ...executor,
    },
  });
}

it('serializes distinct Metaso requests, shares duplicates and keeps PubMed concurrent', async (t) => {
  const requests = mockRounds(t, [
    call('1', 'A'), call('2', 'B'), call('3', 'A'), call('4', 'C', 'pubmed_search'),
  ]);
  const events: string[] = [];
  const result = await run({
    async metasoSearch(query) {
      events.push(query);
      await Promise.resolve();
      events.push(query + ' done');
      return { content: query, citations: [] };
    },
    async pubmedSearch() {
      events.push('PubMed');
      await new Promise<void>((resolve) => setImmediate(resolve));
      events.push('PubMed done');
      return [];
    },
  });
  assert.deepEqual(events.filter((e) => !e.startsWith('PubMed')), ['A', 'A done', 'B', 'B done']);
  assert.ok(events.indexOf('PubMed') < events.indexOf('A done'));
  assert.ok(events.indexOf('A') < events.indexOf('PubMed done'));
  const replies = requests[1].filter((m) => m.role === 'tool');
  assert.deepEqual(replies.map((m) => m.tool_call_id), ['1', '2', '3', '4']);
  assert.equal(replies[0].content, replies[2].content);
  assert.deepEqual(result.toolTrace.map((item) => item.ok), [true, true, true, true]);
});

it('continues after a failure and allows a fresh attempt in the next round', async (t) => {
  mockRounds(t, [call('1', 'A'), call('2', 'B')], [call('3', 'A')]);
  const queries: string[] = [];
  const result = await run({
    async metasoSearch(query) {
      queries.push(query);
      if (queries.length === 1) throw new Error('HTTP 502');
      return { content: query, citations: [] };
    },
  });
  assert.deepEqual(queries, ['A', 'B', 'A']);
  assert.equal(result.toolTrace[0].ok, false);
  assert.deepEqual(result.toolTrace.map((item) => item.ok), [false, true, true]);
});

it('drops queued Metaso calls when the user cancels', async (t) => {
  const requests = mockRounds(t, [call('1', 'A'), call('2', 'B')]);
  const controller = new AbortController();
  const queries: string[] = [];
  const pending = run({
    async metasoSearch(query) {
      queries.push(query);
      await Promise.resolve();
      controller.abort();
      throw controller.signal.reason;
    },
  }, controller.signal);
  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(queries, ['A']);
  assert.equal(requests.length, 1);
});

it('keeps already collected evidence when the next planning request fails', async (t) => {
  let round = 0;
  t.mock.method(globalThis, 'fetch', async () => ++round === 1
    ? Response.json({ message: { tool_calls: [call('1', 'test')] } })
    : new Response('sensitive response', { status: 503 })
  );
  const evidence = { link: 'https://example.org/1', title: '检索规划意外中断时保留的有效文献标题' };
  const result = await run({ metasoSearch: async () => ({ content: 'test', citations: [evidence] }) });
  assert.equal(round, 2);
  assert.equal(result.citations[0].link, evidence.link);
  assert.match(result.interruption!, /中断.*503.*保留/);
  assert.doesNotMatch(JSON.stringify(result), /sensitive/);
  assert.equal(result.toolTrace[0].ok, true);
});

it('does not report a cancelled second planning round as an interruption', async (t) => {
  const controller = new AbortController();
  let round = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    if (++round === 1) return Response.json({ message: { tool_calls: [call('1', 'test')] } });
    controller.abort();
    throw new Error('transport failed');
  });
  await assert.rejects(run({}, controller.signal), { name: 'AbortError' });
});

it('rejects a first-round planning failure without forwarding unknown provider text', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'private' }, { status: 401 }));
  await assert.rejects(run({}), (error: Error) =>
    /检索规划.*401/.test(error.message) && !error.message.includes('private')
  );
});

it('rejects disabled or unknown tools without invoking them and keeps valid calls in order', async (t) => {
  const requests = mockRounds(t, [
    call('1', 'test', 'deepseek_web_search'), call('2', 'test', 'deepseek_web_fetch'),
    call('3', 'test', 'pubmed_search'), call('4', 'test', 'unknown_tool'),
    call('5', 'test', 'metaso_scholar_search'),
  ]);
  const called: string[] = [];
  const result = await runSearchAgent({
    userInput: 'test', sources: ['pubmed'],
    executor: {
      deepseekSearch: async () => { called.push('search'); return []; },
      deepseekFetch: async () => { called.push('fetch'); return null; },
      pubmedSearch: async () => { called.push('pubmed'); return []; },
      metasoSearch: async () => { called.push('metaso'); return { citations: [], content: '' }; },
    },
  });
  assert.deepEqual(called, ['pubmed']);
  assert.deepEqual(result.toolTrace.map((item) => item.ok), [false, false, true, false, false]);
  const replies = requests[1].filter((m) => m.role === 'tool');
  assert.deepEqual(replies.map((m) => m.tool_call_id), ['1', '2', '3', '4', '5']);
  assert.match(JSON.parse(replies[0].content).error, /未启用/);
  assert.equal(JSON.parse(replies[2].content).count, 0);
});

it('returns evidence immediately at the round limit without a separate summary request', async (t) => {
  const requests = mockRounds(t, [call('1', 'test')]);
  const result = await runSearchAgent({
    maxRounds: 1, userInput: 'test', sources: ['metaso'],
    executor: {
      deepseekSearch: async () => [],
      deepseekFetch: async () => null,
      pubmedSearch: async () => [],
      metasoSearch: async () => ({
        content: 'whole unfiltered results',
        citations: [{ title: '有效文献的正常完整题名示例', link: 'https://example.org/valid' }],
      }),
    },
  });
  assert.equal(requests.length, 1);
  assert.equal(result.citations.length, 1);
  assert.equal(result.interruption, undefined);
  assert.doesNotMatch(JSON.stringify(result), /whole unfiltered results/);
});
