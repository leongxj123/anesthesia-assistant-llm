import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildSearchTools,
  createMetasoSearch,
  createSearchExecutor,
  SearchToolError,
  executeToolCall,
  parseToolArgs,
  type ToolExecutor,
} from './agent-tools';

describe('parseToolArgs', () => {
  it('parses valid json', () => {
    const args = parseToolArgs('{"query":"ASA分级"}');
    assert.equal(args.query, 'ASA分级');
  });

  it('returns empty object on invalid json', () => {
    assert.deepEqual(parseToolArgs('not-json'), {});
  });
});

describe('buildSearchTools', () => {
  it('includes deepseek tools when enabled', () => {
    const tools = buildSearchTools(['deepseek']);
    const names = tools.map((t) => t.function.name);
    assert.ok(names.includes('deepseek_web_search'));
    assert.ok(names.includes('deepseek_web_fetch'));
    assert.equal(names.includes('pubmed_search'), false);
  });

  it('includes all sources', () => {
    const tools = buildSearchTools(['deepseek', 'metaso', 'pubmed']);
    assert.equal(tools.length, 4);
  });

  it('returns empty when no sources', () => {
    assert.equal(buildSearchTools([]).length, 0);
  });
});

describe('Metaso tool', () => {
  const call = {
    id: 'test',
    function: { name: 'metaso_scholar_search', arguments: '{"query":"test"}' },
  };
  function setup(apiKey = '') {
    const notices: string[] = [];
    const controller = new AbortController();
    const executor: ToolExecutor = {
      deepseekSearch: async () => [],
      deepseekFetch: async () => null,
      pubmedSearch: async () => [],
      metasoSearch: createMetasoSearch({
        scopes: ['scholar', 'document'],
        apiKey,
        signal: controller.signal,
        onNotice: (message) => notices.push(message),
      }),
    };
    return { notices, controller, run: () => executeToolCall(call, executor) };
  }

  it('reports a failure to the agent, deduplicating notices only within one turn', async (t) => {
    t.mock.method(globalThis, 'fetch', async () =>
      Response.json({ source: 'metaso', error: '学术检索请求过于频繁' }, { status: 429 })
    );
    const turn = setup();
    const result = await turn.run();
    assert.equal(result.trace.ok, false);
    assert.match(result.trace.summary, /429.*请求过于频繁/);
    assert.equal(JSON.parse(result.content).error, turn.notices[0]);
    assert.deepEqual(result.citations, []);
    await turn.run();
    assert.equal(turn.notices.length, 1);
    const next = setup();
    await next.run();
    assert.deepEqual(next.notices, turn.notices);
  });

  it('respects Retry-After for queued searches without leaking a gateway response', async (t) => {
    t.mock.timers.enable({ apis: ['Date'] });
    const request = t.mock.method(globalThis, 'fetch', async () =>
      Response.json({ error: 'private gateway text' }, { status: 429, headers: { 'Retry-After': '30' } })
    );
    const turn = setup();
    const first = await turn.run();
    assert.match(first.trace.summary, /429/);
    assert.doesNotMatch(first.content + turn.notices.join(''), /private/);
    await turn.run();
    assert.equal(request.mock.callCount(), 1);
    t.mock.timers.tick(30_000);
    await turn.run();
    assert.equal(request.mock.callCount(), 2);
  });

  it('keeps partial results and passes scope warnings to both user and agent', async (t) => {
    const warnings = ['学术检索超时'];
    const citation = { title: '文库条目', link: 'https://example.org/doc', metasoScope: 'document' };
    const request = t.mock.method(globalThis, 'fetch', async () =>
      Response.json({ content: '摘录', citations: [citation], warnings })
    );
    const turn = setup(' test-key ');
    const result = await turn.run();
    assert.equal(JSON.parse(String(request.mock.calls[0].arguments[1]?.body)).apiKey, 'test-key');
    assert.equal(result.trace.ok, true);
    assert.match(result.trace.summary, /部分失败.*学术检索超时/);
    assert.match(turn.notices[0], /学术检索超时/);
    assert.deepEqual(JSON.parse(result.content).warnings, warnings);
    assert.equal(JSON.parse(result.content).content, '摘录');
    assert.deepEqual(result.citations, [{ ...citation, source: 'metaso' }]);
  });

  it('allows a genuine zero-hit search and omits a blank key', async (t) => {
    const request = t.mock.method(globalThis, 'fetch', async () =>
      Response.json({ content: '', citations: [] })
    );
    const turn = setup('   ');
    const result = await turn.run();
    assert.equal('apiKey' in JSON.parse(String(request.mock.calls[0].arguments[1]?.body)), false);
    assert.equal(result.trace.ok, true);
    assert.match(result.trace.summary, /0 条/);
    assert.deepEqual(turn.notices, []);
  });

  it('does not treat malformed responses or network errors as successful empty results', async (t) => {
    const responses = [
      new Response('<html>private gateway details</html>', { status: 502 }),
      Response.json({}),
      Response.json({ error: '请求已中断' }, { status: 499 }),
    ];
    t.mock.method(globalThis, 'fetch', async () => {
      if (responses.length) return responses.shift();
      throw new TypeError('private network details');
    });
    for (const pattern of [/502.*格式异常/, /格式异常/, /499/, /无法连接/]) {
      const result = await setup().run();
      assert.equal(result.trace.ok, false);
      assert.match(result.trace.summary, pattern);
      assert.doesNotMatch(result.content, /private/);
    }
  });

  it('propagates cancellation during body parsing without a notice', async (t) => {
    const turn = setup();
    t.mock.method(globalThis, 'fetch', async () => ({
      json: async () => {
        turn.controller.abort();
        throw new DOMException('Aborted', 'AbortError');
      },
    }));
    await assert.rejects(turn.run(), { name: 'AbortError' });
    assert.deepEqual(turn.notices, []);
  });
});

describe('shared per-message search executor', () => {
  const defaults: ToolExecutor = {
    metasoSearch: async () => ({ content: '', citations: [] }),
    deepseekFetch: async () => null,
    deepseekSearch: async () => [],
    pubmedSearch: async () => [],
  };

  it('shares concurrent calls and empty successes but retries failed or partial work', async () => {
    let count = 0;
    const executor = createSearchExecutor({
      ...defaults,
      pubmedSearch: async () => {
        if (++count === 1) throw new SearchToolError('PubMed 检索超时');
        if (count === 2) return { citations: [], warnings: ['未获取摘要'] };
        return [];
      },
    });
    const call = { id: 'a', function: { name: 'pubmed_search', arguments: '{"query":"query"}' } };
    const first = await executeToolCall(call, executor);
    assert.equal(first.trace.ok, false);
    assert.match(first.trace.summary, /超时/);
    const partial = await executeToolCall(call, executor);
    assert.equal(partial.trace.partial, true);
    const [empty] = await Promise.all([executeToolCall(call, executor), executeToolCall(call, executor)]);
    assert.equal(empty.trace.ok, true);
    assert.equal(empty.trace.partial, false);
    await executeToolCall(call, executor);
    assert.equal(count, 3);
  });

  it('provides abstract excerpts and bibliographic metadata to the planner', async () => {
    const result = await executeToolCall(
      { id: 'a', function: { name: 'pubmed_search', arguments: '{"query":"test"}' } },
      { ...defaults, pubmedSearch: async () => [{
        title: 'Title', link: 'https://example.org', date: '2024 Apr 25', doi: '10.1000/example',
        abstract: 'a'.repeat(700), publicationTypes: ['Review'],
      }] }
    );
    const article = JSON.parse(result.content).results[0];
    assert.equal(article.abstract.length, 600);
    assert.equal(article.year, '2024');
    assert.equal(article.doi, '10.1000/example');
    assert.deepEqual(article.publicationTypes, ['Review']);
  });

  it('keeps errors separate from empty results and hides transport details', async () => {
    const result = await executeToolCall(
      { id: 'a', function: { name: 'deepseek_web_search', arguments: '{"query":"test"}' } },
      { ...defaults, deepseekSearch: async () => { throw new Error('private message'); } }
    );
    assert.equal(result.trace.ok, false);
    assert.match(result.trace.summary, /DeepSeek.*失败/);
    assert.doesNotMatch(result.content, /private message/);
  });
});
