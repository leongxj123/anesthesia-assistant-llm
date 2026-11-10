import { Conversation, ChatMessage, ChatMode } from './types';

const HISTORY_KEY = 'anesthesia-assistant-history';
const ACTIVE_CONV_KEY = 'anesthesia-assistant-active-conv';
const MAX_CONVERSATIONS = 100;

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
  const payload = conversations.slice(0, MAX_CONVERSATIONS).map(sanitizeConversation);

  const tryWrite = (list: Conversation[]) => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  };

  try {
    tryWrite(payload);
  } catch (err) {
    // QuotaExceeded：逐步丢掉最旧会话再试
    const isQuota =
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED');
    if (!isQuota) {
      console.warn('[History] 写入失败:', err);
      return;
    }
    let list = payload;
    while (list.length > 1) {
      list = list.slice(0, Math.max(1, Math.floor(list.length / 2)));
      try {
        tryWrite(list);
        console.warn(`[History] 存储空间不足，已裁剪至 ${list.length} 条会话`);
        return;
      } catch {
        /* continue shrinking */
      }
    }
    try {
      tryWrite(list.slice(0, 1));
    } catch {
      localStorage.removeItem(HISTORY_KEY);
      console.warn('[History] 存储空间严重不足，已清空历史');
    }
  }
}

export function listConversations(): Conversation[] {
  return readAll().sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getConversation(id: string): Conversation | undefined {
  return readAll().find((c) => c.id === id);
}

export function saveConversation(conv: Conversation): void {
  const all = readAll();
  const sanitized = sanitizeConversation(conv);
  const idx = all.findIndex((c) => c.id === sanitized.id);
  if (idx >= 0) {
    all[idx] = sanitized;
  } else {
    all.unshift(sanitized);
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
  localStorage.removeItem(ACTIVE_CONV_KEY);
}

/** 记住当前打开的会话，离开页面后可自动恢复 */
export function getActiveConversationId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(ACTIVE_CONV_KEY);
  } catch {
    return null;
  }
}

export function setActiveConversationId(id: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (id) localStorage.setItem(ACTIVE_CONV_KEY, id);
    else localStorage.removeItem(ACTIVE_CONV_KEY);
  } catch {
    /* ignore quota / private mode */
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
