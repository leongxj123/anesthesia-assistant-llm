import { Conversation, ChatMessage, ChatMode } from './types';

const HISTORY_KEY = 'anesthesia-assistant-history';
const MAX_CONVERSATIONS = 100;

// --- Read / Write ---

function readAll(): Conversation[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as Conversation[];
  } catch (err) {
    console.warn('[History] 对话历史数据损坏，已清除:', err);
    localStorage.removeItem(HISTORY_KEY);
    return [];
  }
}

function writeAll(conversations: Conversation[]): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(HISTORY_KEY, JSON.stringify(conversations.slice(0, MAX_CONVERSATIONS)));
}

// --- Public API ---

export function listConversations(): Conversation[] {
  return readAll().sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getConversation(id: string): Conversation | undefined {
  return readAll().find((c) => c.id === id);
}

export function saveConversation(conv: Conversation): void {
  const all = readAll();
  const idx = all.findIndex((c) => c.id === conv.id);
  if (idx >= 0) {
    all[idx] = conv;
  } else {
    all.unshift(conv);
  }
  writeAll(all);
}

export function deleteConversation(id: string): void {
  writeAll(readAll().filter((c) => c.id !== id));
}

export function deleteConversations(ids: string[]): void {
  const idSet = new Set(ids);
  writeAll(readAll().filter((c) => !idSet.has(c.id)));
}

export function clearAllConversations(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(HISTORY_KEY);
}

// --- Helpers ---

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

export function generateTitle(messages: ChatMessage[]): string {
  const firstUser = messages.find((m) => m.role === 'user');
  if (!firstUser) return '新对话';
  // Strip file markers and take first 30 chars
  const text = firstUser.content
    .replace(/\[患者资料\]\s*/g, '')
    .replace(/\[用户输入\]\s*/g, '')
    .replace(/\[文件:.*?\]/g, '')
    .replace(/\[图片:.*?\]/g, '')
    .trim();
  if (!text) return '新对话';
  return text.length > 30 ? text.slice(0, 30) + '...' : text;
}
