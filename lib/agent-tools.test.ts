import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildSearchTools, parseToolArgs } from './agent-tools';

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
