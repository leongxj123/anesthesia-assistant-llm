import assert from 'node:assert/strict';
import { describe, it, type TestContext } from 'node:test';
import {
  clearAllConversations, createConversation, deleteConversations, generateTitle,
  getActiveConversationId, loadHistory, saveConversation, setActiveConversationId, stripImagesForStorage,
} from './history';
import { ownsGeneration, sameSnapshot, turnHistory, type SavedSnapshot } from './chat-session';
import { loadLiteratureConfig, saveLiteratureConfig } from './literature-config';
import { extractImageText, extractPdfText } from './file-extract';
import type { ChatMessage, Conversation } from './types';

function memoryStorage(t: TestContext) {
  const values = new Map<string, string>();
  const storage = {
    full: false,
    get length() { return values.size; },
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) {
      if (this.full) throw new DOMException('quota', 'QuotaExceededError');
      values.set(key, value);
    },
    removeItem: (key: string) => values.delete(key),
  };
  const originals = ['window', 'localStorage'].map((key) =>
    [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  Object.defineProperty(globalThis, 'window', { value: {}, configurable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  t.after(() => {
    clearAllConversations();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  return { storage, values };
}

const sample = (id: string): Conversation => ({
  ...createConversation('consultation'), id,
  messages: [{ id: 'q', role: 'user', content: '测试', timestamp: 1 }],
});

describe('conversation storage', () => {
  it('retains the active conversation and all older items beyond 100', (t) => {
    memoryStorage(t);
    for (let i = 0; i < 102; i++) saveConversation(sample(String(i)));
    setActiveConversationId('0');
    const { conversations, warning } = loadHistory();
    assert.equal(warning, null);
    assert.equal(conversations.length, 102);
    assert.ok(conversations.some((c) => c.id === getActiveConversationId()));
    assert.equal(clearAllConversations(), true);
    assert.equal(getActiveConversationId(), null);
    assert.deepEqual(loadHistory().conversations, []);
  });

  it('never evicts old history on quota errors and retries all unsaved edits', (t) => {
    const { storage, values } = memoryStorage(t);
    saveConversation(sample('A'));
    const initial = [...values];
    storage.full = true;
    const b = sample('B');
    b.messages[0].images = [{ name: 'test.jpg', dataUrl: 'data:image/jpeg;base64,AAAA' }];
    const result = saveConversation(b);
    assert.match(result.warning!, /导出/);
    assert.deepEqual([...values], initial);
    assert.equal(result.conversations.find((c) => c.id === 'B')?.messages[0].images, undefined);
    // 删除已经单独保存的项目无需重写整个历史，即使空间不足也可以移除。
    assert.ok(loadHistory().conversations.some((c) => c.id === 'A'));
    assert.equal(saveConversation(sample('C')).conversations.length, 3);
    assert.equal(deleteConversations(['C']), true);
    storage.full = false;
    assert.equal(loadHistory(true).warning, null);
    assert.deepEqual(loadHistory().conversations.map((c) => c.id).sort(), ['A', 'B']);
    storage.full = true;
    assert.equal(deleteConversations(['A']), true);
    assert.deepEqual(loadHistory().conversations.map((c) => c.id), ['B']);
  });

  it('keeps corrupt history untouched even when new messages arrive', (t) => {
    const { values } = memoryStorage(t);
    values.set('anesthesia-assistant-history', '{bad-json');
    assert.match(loadHistory().warning!, /保留原始数据/);
    assert.equal(saveConversation(sample('B')).conversations[0].id, 'B');
    assert.equal(values.get('anesthesia-assistant-history'), '{bad-json');
  });

  it('preserves disabled sources and the master switch when settings change', (t) => {
    const { values } = memoryStorage(t);
    values.set('litConfig', JSON.stringify({ enabled: false, sources: ['metaso'], metasoScopes: ['image'] }));
    const restored = loadLiteratureConfig();
    assert.deepEqual(restored.metasoScopes, ['image']);
    saveLiteratureConfig(restored);
    const fromSettings = loadLiteratureConfig(['scholar']);
    assert.deepEqual(fromSettings.sources, ['metaso']);
    assert.deepEqual(fromSettings.metasoScopes, ['scholar']);
    assert.equal(fromSettings.enabled, false);
  });
});

describe('chat session isolation', () => {
  it('does not start OCR for discarded input and releases PDF processing on cancellation', async (t) => {
    memoryStorage(t);
    const aborted = AbortSignal.abort();
    const file = new File(['sample'], 'test.pdf');
    await assert.rejects(extractImageText(file, { signal: aborted }), { name: 'AbortError' });
    await assert.rejects(extractPdfText(file, aborted), { name: 'AbortError' });
    const controller = new AbortController();
    let destroyed = 0;
    let pages = 0;
    window.pdfjsLib = {
      GlobalWorkerOptions: { workerSrc: '' },
      getDocument: () => ({
        destroy: async () => { destroyed++; },
        promise: Promise.resolve({
          numPages: 10,
          getPage: async () => ({
            getTextContent: async () => {
              pages++;
              controller.abort();
              return { items: [{ str: 'test' }] };
            },
          }),
        }),
      }),
    };
    await assert.rejects(extractPdfText(file, controller.signal), { name: 'AbortError' });
    assert.equal(destroyed, 1);
    assert.equal(pages, 1);
  });

  it('does not write a new history snapshot just because the sidebar refreshed', () => {
    const saved: SavedSnapshot = {
      id: 'A', messages: sample('A').messages, mode: 'consultation',
      form: { age: '', sex: '', surgery: '', diagnosis: '', comorbidities: '', medications: '', labs: '', notes: '' },
    };
    assert.ok(sameSnapshot(saved, { ...saved }));
    assert.ok(!sameSnapshot(saved, { ...saved, id: 'B' }));
    assert.ok(!sameSnapshot(saved, { ...saved, messages: [...saved.messages] }));
    assert.ok(!sameSnapshot(saved, { ...saved, form: { ...saved.form, age: '25' } }));
    assert.ok(!sameSnapshot(saved, { ...saved, mode: 'freeChat' }));
  });

  it('rejects late callbacks even when a new turn starts in the same conversation', () => {
    const first = new AbortController();
    const second = new AbortController();
    assert.ok(ownsGeneration(first, 'A', first, 'A', 'A'));
    assert.ok(!ownsGeneration(first, 'A', second, 'A', 'A'));
    assert.ok(!ownsGeneration(first, 'A', first, 'B', 'A'));
    assert.ok(!ownsGeneration(first, 'A', null, 'A', null));
  });

  it('uses the exact original user turn for continuation and does not mutate edited history', () => {
    const user = sample('A').messages[0];
    const answer: ChatMessage = { id: 'a', role: 'assistant', content: '草稿', timestamp: 2, generation: 'interrupted' };
    const messages = [user, answer, { ...user, id: 'q2' }, { ...answer, id: 'a2' }];
    assert.deepEqual(turnHistory(messages, 'q2')?.baseHistory, [user, answer]);
    const continued = turnHistory(messages, undefined, [], messages[3]);
    assert.deepEqual(continued?.baseHistory, [user, answer]);
    assert.equal(continued?.originalUser, messages[2]);
    assert.equal(turnHistory(messages, undefined, [], answer), null);
    assert.equal(turnHistory(messages, undefined, [], { ...answer, id: 'missing' }), null);
    assert.equal(messages.length, 4);
  });

  it('only resumes the last interrupted or stopped answer with actual text', () => {
    const user = sample('A').messages[0];
    const answer: ChatMessage = { id: 'a', role: 'assistant', content: '草稿', timestamp: 2, generation: 'stopped' };
    assert.equal(turnHistory([user, answer], undefined, undefined, answer)?.originalUser, user);
    for (const invalid of [
      { ...answer, content: '  ' }, { ...answer, generation: undefined }, { ...answer, generation: 'streaming' as const },
    ]) {
      assert.equal(turnHistory([user, invalid], undefined, undefined, invalid), null);
    }
    assert.equal(turnHistory([answer], undefined, undefined, answer), null);
  });
});

describe('stripImagesForStorage', () => {
  it('removes images but keeps OCR text content', () => {
    const messages: ChatMessage[] = [
      {
        id: '1',
        role: 'user',
        content: '[图片OCR: a.jpg]\n血糖 6.1',
        images: [{ name: 'a.jpg', dataUrl: 'data:image/jpeg;base64,AAAA' }],
        timestamp: 1,
      },
    ];
    const out = stripImagesForStorage(messages);
    assert.equal(out[0].content.includes('血糖'), true);
    assert.equal(out[0].images, undefined);
  });
});

describe('generateTitle', () => {
  it('uses first user message trimmed', () => {
    const title = generateTitle([
      { id: '1', role: 'user', content: '拟行腹腔镜胆囊切除，DES支架术后', timestamp: 1 },
    ]);
    assert.equal(title.includes('腹腔镜'), true);
  });

  it('strips patient markers', () => {
    const title = generateTitle([
      {
        id: '1',
        role: 'user',
        content: '[患者资料]\n[图片OCR: x.png]\n高血压患者拟行手术',
        timestamp: 1,
      },
    ]);
    assert.equal(title.includes('高血压'), true);
    assert.equal(title.includes('患者资料'), false);
  });

  it('prefers first line and avoids mid-word truncation markers like CO...', () => {
    const title = generateTitle(
      [
        {
          id: '1',
          role: 'user',
          content:
            '患者，女，72岁，拟行右上肺叶切除术（肺癌）。\n既往史：COPD 8年，间歇喘息',
          timestamp: 1,
        },
      ],
      48
    );
    assert.equal(title.includes('肺叶切除'), true);
    assert.equal(title.includes('COPD 8年'), false);
  });

  it('skips OCR instruction noise when choosing title', () => {
    const title = generateTitle([
      {
        id: '1',
        role: 'user',
        content:
          '[患者资料]\n[图片OCR: shot.png]\n我们需要回答用户。需要提取图片文字，按原文排列\n患者，女，46岁，拟行腹腔镜右侧肾上腺切除术（嗜铬细胞瘤）。',
        timestamp: 1,
      },
    ]);
    assert.equal(title.includes('我们需要回答'), false);
    assert.equal(title.includes('嗜铬细胞瘤') || title.includes('肾上腺'), true);
  });
});
