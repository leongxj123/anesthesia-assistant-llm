import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { historyGroups, PINNED_HISTORY_KEY, readPinnedIds, savePinnedIds } from './history-view';
import type { Conversation } from './types';

const now = new Date(2026, 0, 2, 2);
function item(id: string, ageDays: number): Conversation {
  const time = new Date(2026, 0, 2 - ageDays, 1).getTime();
  return {
    id, title: `对话 ${id}`, mode: 'consultation', createdAt: time, updatedAt: time,
    messages: [
      { id: 's', role: 'system', content: '系统提示', timestamp: time },
      { id: 'm', role: 'user', content: 'ASA 分级', timestamp: time },
    ],
    patientForm: { age: '', sex: '', surgery: '骨科', diagnosis: '', comorbidities: '', medications: '', labs: '', notes: '' },
  };
}

describe('history sidebar', () => {
  it('groups by local date, with pins present once and newest updates first', () => {
    const items = [0, 1, 2, 6, 7, 29, 30, 31].reverse().map((days) => item(String(days), days));
    const sections = historyGroups(items, '', new Set(['31', 'deleted']), now);
    assert.deepEqual(sections.map(({ label, items }) => [label, items.map((c) => c.id)]), [
      ['已置顶', ['31']], ['今天', ['0']], ['昨天', ['1']], ['近 7 天', ['2', '6']],
      ['近 30 天', ['7', '29']], ['更早', ['30']],
    ]);
    assert.equal(items[0].id, '31');
  });

  it('searches titles, case notes and visible messages without exposing system instructions', () => {
    const items = [item('A', 0)];
    for (const query of [' 对话 a ', 'asa', '骨科']) {
      assert.equal(historyGroups(items, query, new Set(), now)[0].items[0].id, 'A');
    }
    assert.deepEqual(historyGroups(items, '系统提示', new Set(), now), []);
  });

  it('stores only pinned IDs and handles bad or blocked storage', (t) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const values = new Map<string, string>();
    let blocked = false;
    const storage = {
      getItem: (key: string) => values.get(key),
      setItem(key: string, value: string) {
        if (blocked) throw new Error('storage unavailable');
        values.set(key, value);
      },
      removeItem: (key: string) => values.delete(key),
    };
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, 'localStorage', original);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    });
    values.set(PINNED_HISTORY_KEY, 'broken');
    assert.deepEqual([...readPinnedIds()], []);
    assert.ok(savePinnedIds(new Set(['id1'])));
    assert.deepEqual([...values], [[PINNED_HISTORY_KEY, '["id1"]']]);
    blocked = true;
    assert.equal(savePinnedIds(new Set(['id2'])), false);
    assert.deepEqual([...readPinnedIds()], ['id1']);
    assert.ok(savePinnedIds(new Set()));
    assert.equal(values.size, 0);
  });
});
