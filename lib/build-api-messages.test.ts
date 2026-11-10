import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildApiMessages } from './build-api-messages';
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
