import type { ChatMessage, ChatMode, PatientFormSnapshot } from './types';

/** React 状态按不可变快照更新。只比较引用，流式出字时不序列化整段病例。 */
export interface SavedSnapshot {
  id: string;
  messages: ChatMessage[];
  form: PatientFormSnapshot;
  mode: ChatMode;
}

export function sameSnapshot(saved: SavedSnapshot | null, next: SavedSnapshot): boolean {
  return saved?.id === next.id && saved.messages === next.messages &&
    saved.form === next.form && saved.mode === next.mode;
}

export function ownsGeneration(
  controller: AbortController, conversation: string,
  current: AbortController | null, active: string | null, streaming: string | null
) {
  return current === controller && active === conversation && streaming === conversation;
}

/** 编辑、重新生成、续写只有在发送时才确定要保留的前文。 */
export function turnHistory(
  messages: ChatMessage[], editingId?: string, override?: ChatMessage[], resume?: ChatMessage
) {
  if (resume) {
    const last = messages.at(-1);
    const user = messages.at(-2);
    if (
      !last || last !== resume || last.role !== 'assistant' || !last.content.trim() ||
      (last.generation !== 'interrupted' && last.generation !== 'stopped') || user?.role !== 'user'
    ) return null;
    return { baseHistory: messages.slice(0, -2), originalUser: user };
  }
  const index = editingId ? messages.findIndex((m) => m.id === editingId && m.role === 'user') : -1;
  return { baseHistory: override ?? (index < 0 ? messages : messages.slice(0, index)), originalUser: undefined };
}
