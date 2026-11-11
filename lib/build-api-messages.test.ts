import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildApiMessages, selectHistoryForApi } from './build-api-messages';
import { MAX_HISTORY_MESSAGES } from './constants';
import type { ChatMessage } from './types';

function msg(
  partial: Partial<ChatMessage> & Pick<ChatMessage, 'id' | 'role' | 'content'>,
): ChatMessage {
  return { timestamp: 1, ...partial };
}

describe('buildApiMessages', () => {
  it('starts with system and appends latest user text', () => {
    const latest = msg({ id: 'u2', role: 'user', content: '第二轮' });
    const out = buildApiMessages({
      systemContent: 'SYS',
      history: [
        msg({ id: 'u1', role: 'user', content: '第一轮' }),
        msg({ id: 'a1', role: 'assistant', content: '答' }),
        latest,
      ],
      latestUser: latest,
      latestUserText: '第二轮（带患者）',
    });
    assert.equal(out[0].role, 'system');
    assert.equal(out[0].content, 'SYS');
    assert.equal(out.at(-1)?.role, 'user');
    assert.equal(out.at(-1)?.content, '第二轮（带患者）');
    assert.equal(out.length, 4);
  });

  it('keeps images on latest user as multimodal parts', () => {
    const latest = msg({
      id: 'u1',
      role: 'user',
      content: '看图',
      images: [{ name: 'x.png', dataUrl: 'data:image/png;base64,xx' }],
    });
    const out = buildApiMessages({
      systemContent: 'SYS',
      history: [latest],
      latestUser: latest,
      latestUserText: '看图 OCR',
    });
    const last = out.at(-1)!;
    assert.ok(Array.isArray(last.content));
    const parts = last.content as Array<{ type: string }>;
    assert.equal(parts[0].type, 'text');
    assert.equal(parts[1].type, 'image_url');
  });
});

describe('selectHistoryForApi', () => {
  it('pins the first long case message when truncating', () => {
    const caseText = '患者男68岁拟行肺叶切除COPD肺功能差请会诊'.padEnd(90, '。');
    const prior: ChatMessage[] = [
      msg({ id: 'case', role: 'user', content: caseText }),
      msg({ id: 'a0', role: 'assistant', content: '首轮意见' }),
    ];
    for (let i = 1; i <= MAX_HISTORY_MESSAGES; i++) {
      prior.push(msg({ id: `u${i}`, role: 'user', content: `追问${i}` }));
      prior.push(msg({ id: `a${i}`, role: 'assistant', content: `答${i}` }));
    }
    const selected = selectHistoryForApi(prior);
    assert.ok(selected.length <= MAX_HISTORY_MESSAGES);
    assert.equal(selected[0].id, 'case');
    assert.ok(selected[0].content.includes('肺叶切除'));
  });

  it('compresses older assistant bodies', () => {
    const long = '甲'.repeat(1200);
    const prior: ChatMessage[] = [];
    for (let i = 0; i < 6; i++) {
      prior.push(msg({ id: `u${i}`, role: 'user', content: `问${i}` }));
      prior.push(msg({ id: `a${i}`, role: 'assistant', content: long }));
    }
    const selected = selectHistoryForApi(prior);
    const assistants = selected.filter((m) => m.role === 'assistant');
    assert.ok(assistants[0].content.length < 1200);
    assert.ok(assistants[0].content.includes('已压缩'));
    assert.equal(assistants.at(-1)?.content.length, 1200);
  });
});
