import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseSSEStream } from './stream-parser';

const event = (content: string, finish_reason?: string) =>
  'data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason }] });
async function parse(input: string | ReadableStream, signal?: AbortSignal) {
  const calls: string[] = [];
  await parseSSEStream(new Response(input), {
    onContent: (text) => calls.push(text),
    onDone: () => calls.push('done'),
    onError: () => calls.push('error'),
  }, signal);
  return calls;
}

describe('stream termination', () => {
  it('reads split UTF-8, CRLF and an unterminated last line', async () => {
    const bytes = new TextEncoder().encode(event('第一') + '\r\n\r\n' + event('第二', 'stop'));
    const stream = new ReadableStream({
      start(c) {
        for (const b of bytes) c.enqueue(Uint8Array.of(b));
        c.close();
      },
    });
    assert.deepEqual(await parse(stream), ['第一', '第二', 'done']);
    assert.deepEqual(await parse(event('完整') + '\n\ndata: [DONE]'), ['完整', 'done']);
  });

  it('never accepts an upstream error or a truncated response as success', async () => {
    for (const input of ['', 'data: [DONE]\n', 'data: {"error":{"message":"busy"}}\n', 'data: {bad}\n\ndata: [DONE]\n']) {
      assert.deepEqual(await parse(input), ['error']);
    }
    for (const reason of [undefined, 'length', 'content_filter', 'tool_calls', 'unknown']) {
      const input = event('部分内容', reason) + '\n\n' + (reason ? 'data: [DONE]\n' : '');
      assert.deepEqual(await parse(input), ['部分内容', 'error']);
    }
  });

  it('cancels a stalled stream and reports an idle timeout', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let cancelled = false;
    const pending = parse(new ReadableStream({ cancel() { cancelled = true; } }));
    t.mock.timers.tick(90_001);
    assert.deepEqual(await pending, ['error']);
    assert.equal(cancelled, true);
  });

  it('does not mark an aborted request as completed or failed', async () => {
    assert.deepEqual(await parse('data: [DONE]\n', AbortSignal.abort()), []);
    const ac = new AbortController();
    const reading = parse(new ReadableStream(), ac.signal);
    ac.abort();
    assert.deepEqual(await reading, []);
  });
});
