import assert from 'node:assert/strict';
import { it, type TestContext } from 'node:test';
import { runReply } from './reply-workflow';
import { createDefaultSettings } from './settings';
import { completeDraft, interruptMessages } from './message-state';
import { extractMarkerContext } from './source-markers';
import { POST as factCheck } from '../app/api/fact-check/route';
import type { ChatMessage, Citation } from './types';

const paper: Citation = {
  title: 'Mortality after pulmonary surgery', link: 'https://example.org/article?id=1',
  abstract: 'The observed mortality was 2%.', pmid: '12345',
};
const extra: Citation = {
  title: 'Comparison of two intubation methods', link: 'https://example.org/article?id=2',
  abstract: 'Intubation outcomes were studied.', pmid: '12346',
};
const ok = '{"status":"ok","issues":[]}';
const stream = (content: string, reason = 'stop') =>
  new Response('data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason: reason }] }) + '\n\n');
const tool = (query: string, name = 'pubmed_search') => Response.json({
  message: { content: null, tool_calls: [{ id: 'c', function: { name, arguments: JSON.stringify({ query }) } }] },
});
const end = () => Response.json({ message: { content: '未经筛选的模型小结' } });
const review = (content: string) => Response.json({ content });
const msg = (role: 'user' | 'assistant', content: string): ChatMessage =>
  ({ id: role, timestamp: 1, role, content });

function scenario(t: TestContext, replies: Response[]) {
  const requests: { path: string; body: string }[] = [];
  const steps: string[] = [];
  const messages: ChatMessage[] = [];
  const controller = new AbortController();
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    requests.push({ path, body: String(init.body) });
    return replies.shift() ?? new Response('', { status: 500 });
  });
  const run = async (opts: Partial<Parameters<typeof runReply>[0]> = {}) => {
    await runReply({
      settings: createDefaultSettings(), config: { enabled: true, sources: ['pubmed'] },
      mode: 'freeChat', patientInfo: '表单补充', clinicalContext: '拟行手术：肺叶切除',
      history: [], user: msg('user', '查询死亡率'), continuing: false,
      assistant: { ...msg('assistant', ''), generation: 'streaming' },
      signal: controller.signal, onStart() {},
      onStep: (id, status) => steps.push(id + '.' + status),
      onMessage: (message) => messages.push(message),
      ...opts,
    });
    return messages.at(-1)!;
  };
  return { requests, messages, controller, steps, run };
}

it('keeps only screened papers in the writing prompt and preserves review numbering and links', async (t) => {
  const unrelated = { title: 'Hidden unrelated paper on gemstones', link: 'https://example.org/unrelated' };
  const { requests, run } = scenario(t, [
    tool('mortality'), Response.json({ articles: [paper, unrelated] }), end(),
    stream('死亡率为2%。[参考文献 1]另需评估插管方式。'),
    review('{"queries":["intubation"],"gaps":[]}'),
    tool('intubation'), Response.json({ articles: [extra] }), end(),
    review('{"status":"revised","issues":[{"quote":"另需评估插管方式","what":"缺少引用","action":"建议补标 [参考文献 2]，请核对 [参考文献 99]"}]}'),
  ]);
  const result = await run();
  assert.match(requests[0].body, /拟行手术：肺叶切除/);
  assert.equal(requests[3].path, '/api/chat');
  assert.match(requests[3].body, /The observed mortality/);
  assert.doesNotMatch(requests[3].body, /Hidden unrelated|未经筛选的模型小结|gemstones/);
  const reviewRequest = requests.find(r => r.path === '/api/fact-check' && r.body.includes('待复核回复草稿'));
  assert.match(reviewRequest!.body, /\[2\] \[PubMed\] Comparison/);
  assert.equal(result.evidenceChecks?.[0]?.status, 'unknown');
  assert.equal(result.generation, undefined);
  assert.equal(result.citations?.[0].pmid, paper.pmid);
  assert.equal(result.reviewCitations?.[0].pmid, extra.pmid);
  assert.equal(result.factCheck?.status, 'revised');
  assert.match(result.content, /\[参考文献 1\]⟪另需评估插管方式⟫/);
  assert.match(result.factCheck!.issues[0].action, /\[参考文献 2\]/);
  assert.doesNotMatch(result.factCheck!.issues[0].action, /99/);
});

it('retains a valid search hit after planning fails and distinguishes failed scan from no gaps', async (t) => {
  const { run, steps } = scenario(t, [
    tool('mortality'), Response.json({ articles: [paper] }), new Response('private', { status: 502 }),
    stream('死亡率为2%[参考文献 1]。'), review('INVALID'), review(ok),
  ]);
  const result = await run();
  assert.equal(result.citations?.length, 1);
  assert.match(result.retrievalWarnings?.join() || '', /502/);
  assert.doesNotMatch(JSON.stringify(result), /private/);
  assert.equal(result.factCheck?.status, 'incomplete');
  assert.ok(steps.includes('gapsearch.warning'));
});

it('uses no search or gap tools when asked to stay offline and never passes invalid verification', async (t) => {
  const { run, requests } = scenario(t, [stream('回答'), review('not JSON')]);
  const result = await run({ user: msg('user', '请不要联网，帮我分析') });
  assert.deepEqual(requests.map((r) => r.path), ['/api/chat', '/api/fact-check']);
  assert.equal(result.content, '回答');
  assert.equal(result.factCheck?.status, 'incomplete');
});

it('preserves media and cited material through a failed final review', async (t) => {
  const media = { title: '参考图片', link: 'https://example.org/image', metasoScope: 'image' };
  const { run, requests } = scenario(t, [
    tool('mortality', 'metaso_scholar_search'), Response.json({
      citations: [{ ...paper, metasoScope: 'scholar' }, media], content: '不应回流的秘塔摘要',
    }), end(), stream('死亡率为2%[参考文献 1]。'), review('{"queries":[],"gaps":[]}'), new Response('', { status: 502 }),
  ]);
  const result = await run({ config: { enabled: true, sources: ['metaso'], metasoScopes: ['scholar', 'image'] } });
  assert.doesNotMatch(requests[3].body, /参考图片|不应回流的秘塔摘要/);
  assert.equal(result.citations?.length, 1);
  assert.equal(result.mediaCitations?.[0].link, media.link);
  assert.equal(result.factCheck?.status, 'incomplete');
});

it('preserves raw candidate numbers until continuation finishes and avoids repeating initial retrieval', async (t) => {
  const { run, requests } = scenario(t, [stream('死亡率为', 'length'), stream('2%[参考文献 2]。'), review(ok)]);
  const config = { enabled: false, sources: [] };
  const first = await run({ config, assistant: {
    ...msg('assistant', ''), generation: 'streaming', citations: [extra, paper],
  } });
  assert.equal(first.generation, 'interrupted');
  assert.equal(first.factCheck, undefined);
  assert.equal(first.citations?.length, 2);
  assert.equal(requests.length, 1);
  const result = await run({ config, continuing: true, assistant: { ...first, generation: 'streaming' } });
  assert.deepEqual(requests.map((r) => r.path), ['/api/chat', '/api/chat', '/api/fact-check']);
  assert.deepEqual(JSON.parse(requests[1].body).messages.at(-2), { role: 'assistant', content: first.content });
  assert.equal(result.content, '死亡率为2%[参考文献 1]。');
  assert.equal(result.citations?.[0].pmid, paper.pmid);
  assert.equal(result.factCheck?.status, 'ok');
});

it('cancellation during review keeps a finished draft with a pending review but no false pass', async (t) => {
  const { run, controller, messages } = scenario(t, [stream('已生成'), review(ok)]);
  const running = run({ config: { enabled: false, sources: [] }, onStep(id, status) {
    if (id === 'factcheck' && status === 'active') controller.abort();
  } });
  await assert.rejects(running, { name: 'AbortError' });
  assert.equal(messages.at(-1)?.factCheck?.status, 'incomplete');
  assert.equal(messages.at(-1)?.content, '已生成');
  assert.equal(messages.at(-1)?.generation, undefined);
});

it('recovers only streaming drafts on reload and never reuses incomplete assistant messages as context', async (t) => {
  const [interrupted, finished] = interruptMessages([
    { ...msg('assistant', '一段未完成推断'), generation: 'streaming' }, msg('assistant', '已完成'),
  ]);
  assert.equal(interrupted.generation, 'interrupted');
  assert.equal(finished.generation, undefined);
  const { run, requests } = scenario(t, [stream('已回答'), review(ok)]);
  await run({ history: [interrupted], config: { enabled: false, sources: [] } });
  assert.doesNotMatch(requests[0].body, /未完成推断/);
});

it('marks unsupported references for verification and links a post-sentence badge to the right sentence', () => {
  const content = '死亡率为2%。[参考文献 1]下一句。';
  assert.equal(extractMarkerContext(content, content.indexOf('['), '[参考文献 1]'.length), '死亡率为2%');
  for (const candidate of [
    { ...paper, title: 'Mortality 2% in adults', abstract: undefined },
    { ...paper, title: 'Mortality 2% in adults', abstract: 'The study reported mortality of 12%.' },
  ]) {
    const draft = completeDraft(msg('assistant', content), [candidate], false);
    assert.match(draft.content, /证据不足\/未核实/);
    assert.equal(draft.citations, undefined);
  }
});

it('refuses upstream model errors and valid-looking JSON cut off by a token limit', async (t) => {
  const replies = [Response.json({ choices: [{ finish_reason: 'length', message: { content: ok } }] }),
    Response.json({ choices: [{ message: { content: '  ' } }] }), new Response('secret', { status: 502 })];
  t.mock.method(globalThis, 'fetch', async () => replies.shift()!);
  for (let i = 0; i < 3; i++) {
    const result = await factCheck(new Request('https://example.org/api/fact-check', {
      method: 'POST', body: JSON.stringify({ apiKey: 'dummy', messages: [msg('user', '公开测试')] }),
    }));
    assert.equal(result.status, 502);
    assert.doesNotMatch(await result.text(), /secret|dummy/);
  }
});
