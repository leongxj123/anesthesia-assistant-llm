import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ChatMessage from '../components/ChatMessage';
import type { ChatMessage as Message } from './types';

const draft: Message = { id: 'a', timestamp: 1, role: 'assistant', content: '部分回答' };

function render(message: Message) {
  return renderToStaticMarkup(createElement(ChatMessage, {
    message, isStreaming: false, onRegenerate() {}, onContinue() {},
  }));
}

it('offers continuation only with partial text and always offers retry after a failed generation', () => {
  const partial = render({ ...draft, generation: 'interrupted', generationError: '达到生成长度上限' });
  assert.match(partial, /达到生成长度上限.*继续生成.*重新生成/);
  const empty = render({ ...draft, content: '', generation: 'stopped', generationError: '已停止生成' });
  assert.match(empty, /已停止生成.*重新生成/);
  assert.doesNotMatch(empty, /继续生成/);
});

it('never renders a passed review on an incomplete result and exposes all evidence groups', () => {
  const record = { title: '参考项', link: 'https://example.org' };
  const html = render({
    ...draft, content: '**死亡率**为2%。[参考文献 1]',
    citations: [record], reviewCitations: [{ ...record, title: '补检项' }],
    mediaCitations: [{ ...record, title: '媒体', metasoScope: 'image' }],
    retrievalWarnings: ['文库检索暂缓'], factCheck: { status: 'incomplete', issues: [], note: '请人工核对' },
  });
  for (const label of ['点击定位：死亡率为2%', '复核未完成', '请人工核对', '文库检索暂缓', '复核补检文献', '相关图片与视频']) {
    assert.ok(html.includes(label), label);
  }
  assert.doesNotMatch(html, /未报告问题|未见明显无据项|继续生成/);
});

it('keeps every review issue accessible even if the quote cannot be located in the body', () => {
  const issues = Array.from({ length: 8 }, (_, i) => ({ what: '问题-' + i, action: '复核建议-' + i }));
  const html = render({ ...draft, factCheck: { status: 'revised', issues } });
  assert.match(html, /查看全部 8 条复核意见/);
  assert.match(html, /问题-7.*复核建议-7/);
});
