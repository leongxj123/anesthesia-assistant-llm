import type { Conversation } from './types';

export const PINNED_HISTORY_KEY = 'anesthesia-assistant-pinned-ids';

export function readPinnedIds(): Set<string> {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(PINNED_HISTORY_KEY) || '[]');
    return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

export function savePinnedIds(ids: Set<string>): boolean {
  try {
    if (ids.size) localStorage.setItem(PINNED_HISTORY_KEY, JSON.stringify([...ids]));
    else localStorage.removeItem(PINNED_HISTORY_KEY);
    return true;
  } catch {
    return false;
  }
}

const groups = ['已置顶', '今天', '昨天', '近 7 天', '近 30 天', '更早'] as const;

/** 使用本地日历日期，跨午夜和夏令时均按自然日分组。搜索词不会写入本地存储。 */
export function historyGroups(
  conversations: Conversation[], query: string, pinned: Set<string>, now = new Date()
) {
  const cutoff = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).getTime();
  const limits = [cutoff(0), cutoff(1), cutoff(6), cutoff(29)];
  const sections = groups.map((label) => ({ label, items: [] as Conversation[] }));
  const needle = query.trim().toLowerCase();
  for (const conv of conversations) {
    if (needle && !conv.title.toLowerCase().includes(needle) &&
        !conv.messages.some((m) => m.role !== 'system' && m.content.toLowerCase().includes(needle)) &&
        !Object.values(conv.patientForm ?? {}).some((s) => String(s).toLowerCase().includes(needle))) continue;
    const category = limits.findIndex((limit) => conv.updatedAt >= limit);
    sections[pinned.has(conv.id) ? 0 : category < 0 ? 5 : category + 1].items.push(conv);
  }
  for (const section of sections) section.items.sort((a, b) => b.updatedAt - a.updatedAt);
  return sections.filter((section) => section.items.length);
}
