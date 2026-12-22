import { Conversation, ChatMessage, ChatMode } from './types';

const HISTORY_KEY = 'anesthesia-assistant-history';
const CONVERSATION_PREFIX = HISTORY_KEY + ':conversation:';
const ACTIVE_CONV_KEY = 'anesthesia-assistant-active-conv';

/** 持久化前去掉 base64 图片，OCR 文本已在 content 中，避免撑爆 localStorage */
export function stripImagesForStorage(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((m) => {
    if (!m.images?.length) return m;
    const { images: _omit, ...rest } = m;
    void _omit;
    return rest;
  });
}

function sanitizeConversation(conv: Conversation): Conversation {
  return {
    ...conv,
    messages: stripImagesForStorage(conv.messages),
  };
}

/** 浏览器单次 setItem 失败时原值仍在。未保存的修改只暂存于当前标签页。 */
const pending = new Map<string, Conversation>();
export type HistorySnapshot = { conversations: Conversation[]; warning: string | null };

function isRecord(value: unknown): value is Conversation {
  const c = value as Partial<Conversation> | null;
  return typeof c?.id === 'string' && Array.isArray(c.messages)
    && c.messages.every(m => typeof m?.content === 'string');
}

function readLegacy(): Conversation[] {
  const raw = localStorage.getItem(HISTORY_KEY);
  if (raw === null) return [];
  const data: unknown = JSON.parse(raw);
  if (!Array.isArray(data) || !data.every(isRecord)) {
    throw new Error('无法读取历史记录');
  }
  return data;
}

function conversationKeys() {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(CONVERSATION_PREFIX)) keys.push(key);
  }
  return keys;
}

// 兼容旧版整表。每次只写本次改动的会话，避免多个标签页同时保存时相互覆盖。
function readAll(): Conversation[] {
  if (typeof window === 'undefined') return [];
  const byId = new Map(readLegacy().map(c => [c.id, c]));
  for (const key of conversationKeys()) {
    const raw = localStorage.getItem(key);
    if (raw === null) continue;
    const record: unknown = JSON.parse(raw);
    if (!isRecord(record) || key !== CONVERSATION_PREFIX + record.id) {
      throw new Error('无法读取会话');
    }
    byId.set(record.id, record);
  }
  return [...byId.values()];
}

function mergedHistory(saved: Conversation[]): Conversation[] {
  return [...pending.values(), ...saved.filter((c) => !pending.has(c.id))]
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

const UNSAVED = '本地存储空间不足或不可用。新修改只保留在当前页面，请先导出重要对话，腾出空间后重试。';

/** 解析失败时保留原始记录，禁止用一个空数组覆盖。 */
export function loadHistory(retry = false): HistorySnapshot {
  let saved: Conversation[];
  try {
    saved = readAll();
  } catch {
    return {
      conversations: mergedHistory([]),
      warning: '无法读取本地历史，已保留原始数据。新修改只保留在当前页面，请先导出重要对话。',
    };
  }
  const conversations = mergedHistory(saved);
  if (retry && pending.size) {
    try {
      for (const [id, record] of pending) {
        localStorage.setItem(CONVERSATION_PREFIX + id, JSON.stringify(record));
        pending.delete(id);
      }
    } catch {
      return { conversations, warning: UNSAVED };
    }
  }
  return { conversations, warning: pending.size ? UNSAVED : null };
}

export function listConversations(): Conversation[] {
  return loadHistory().conversations;
}

export function getConversation(id: string): Conversation | undefined {
  return listConversations().find((c) => c.id === id);
}

export function saveConversation(conv: Conversation): HistorySnapshot {
  if (typeof window === 'undefined') return { conversations: [], warning: null };
  pending.set(conv.id, sanitizeConversation(conv));
  return loadHistory(true);
}

/** 恢复被删除的一组记录，不覆盖其他标签页已恢复的同名记录。 */
export function restoreConversations(items: Conversation[]): HistorySnapshot {
  const existing = new Set(loadHistory().conversations.map((c) => c.id));
  for (const item of items) {
    if (!existing.has(item.id)) pending.set(item.id, sanitizeConversation(item));
  }
  return loadHistory(true);
}

export function deleteConversation(id: string): boolean {
  return deleteConversations([id]);
}

export function deleteConversations(ids: string[]): boolean {
  const idSet = new Set(ids);
  try {
    // 先移除旧版中的副本，避免删除新记录后又显示旧内容。
    const saved = readLegacy();
    const next = saved.filter((c) => !idSet.has(c.id));
    if (next.length !== saved.length) localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    for (const id of idSet) {
      localStorage.removeItem(CONVERSATION_PREFIX + id);
      pending.delete(id);
    }
    return true;
  } catch {
    return false;
  }
}

export function clearAllConversations(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const keys = conversationKeys();
    localStorage.removeItem(ACTIVE_CONV_KEY);
    localStorage.removeItem(HISTORY_KEY);
    for (const key of keys) localStorage.removeItem(key);
    pending.clear();
    return true;
  } catch {
    return false;
  }
}

export function getActiveConversationId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(ACTIVE_CONV_KEY);
  } catch {
    return null;
  }
}

export function setActiveConversationId(id: string | null): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (id) localStorage.setItem(ACTIVE_CONV_KEY, id);
    else localStorage.removeItem(ACTIVE_CONV_KEY);
    return true;
  } catch {
    return false;
  }
}

export function createConversation(mode: ChatMode): Conversation {
  return {
    id: Date.now().toString() + Math.random().toString(36).slice(2, 8),
    title: '新对话',
    mode,
    messages: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

/** 从首条用户消息提取可读标题（优先病例首句，跳过 OCR 指令噪声） */
export function generateTitle(messages: ChatMessage[], maxLen = 48): string {
  const firstUser = messages.find((m) => m.role === 'user');
  if (!firstUser) return '新对话';
  const text = firstUser.content
    .replace(/\[患者资料\]\s*/g, '')
    .replace(/\[用户输入\]\s*/g, '')
    .replace(/\[文件:.*?\]/g, '')
    .replace(/\[图片[^\]]*\]/g, '')
    .replace(/\[图片OCR:[^\]]*\]/g, '')
    .replace(/\[PDF提取:[^\]]*\]/g, '')
    .trim();
  if (!text) return '新对话';

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const noise =
    /我们需要回答用户|需要提取图片|需要仔细读图|按原文排列|只输出提取|图片有蓝色背景|文本内容大概|需要确认细节/;
  const clinical =
    lines.find(
      (l) =>
        !noise.test(l) &&
        ( /患者|拟行|主诉|岁/.test(l) || (l.length >= 12 && !/^[-*•]/.test(l)) )
    ) || lines.find((l) => !noise.test(l)) || lines[0] || text;

  if (clinical.length <= maxLen) return clinical;
  return clinical.slice(0, maxLen).replace(/[，,。.；;：:\s]+$/u, '') + '…';
}
