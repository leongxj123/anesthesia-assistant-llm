import { ApiMessage, ChatMessage } from './types';
import { MAX_HISTORY_MESSAGES } from './constants';

/** 早期病例 user 最短长度（用于钉住，避免被条数截断挤掉） */
const CASE_PIN_MIN_CHARS = 80;
/** 最近若干条 assistant 保留全文，更早的压缩 */
const ASSISTANT_FULL_KEEP = 4;
/** 压缩后的 assistant 正文上限 */
const ASSISTANT_COMPRESS_CHARS = 900;

function compressAssistantContent(content: string): string {
  const t = content.trim();
  if (t.length <= ASSISTANT_COMPRESS_CHARS) return content;
  const cut = t.slice(0, ASSISTANT_COMPRESS_CHARS).replace(/\s+\S*$/u, '');
  return `${cut}\n…（上文会诊意见已压缩，细节以最近轮次为准）`;
}

/**
 * 条数截断时尽量保留首条实质病例；并对较早的 assistant 正文做压缩，降低上下文膨胀。
 */
export function selectHistoryForApi(prior: ChatMessage[]): ChatMessage[] {
  let selected: ChatMessage[];

  if (prior.length <= MAX_HISTORY_MESSAGES) {
    selected = prior;
  } else {
    const recent = prior.slice(-MAX_HISTORY_MESSAGES);
    const firstCase = prior.find(
      (m) => m.role === 'user' && m.content.trim().length >= CASE_PIN_MIN_CHARS
    );
    if (firstCase && !recent.some((m) => m.id === firstCase.id)) {
      const room = MAX_HISTORY_MESSAGES - 1;
      const tail = recent.slice(-room).filter((m) => m.id !== firstCase.id);
      selected = [firstCase, ...tail].slice(0, MAX_HISTORY_MESSAGES);
    } else {
      selected = recent;
    }
  }

  const assistantIds = selected.filter((m) => m.role === 'assistant').map((m) => m.id);
  const keepFull = new Set(assistantIds.slice(-ASSISTANT_FULL_KEEP));

  return selected.map((m) => {
    if (m.role !== 'assistant' || keepFull.has(m.id)) return m;
    if (m.content.length <= ASSISTANT_COMPRESS_CHARS) return m;
    return { ...m, content: compressAssistantContent(m.content) };
  });
}

/**
 * 按 DeepSeek 多轮对话规范拼接 messages：
 * system + 历史 user/assistant（可含 Vision 图片块）+ 本轮用户内容
 * 历史中仅保留最近 2 条带图 user，避免请求体过大。
 */
export function buildApiMessages(options: {
  systemContent: string;
  history: ChatMessage[];
  latestUser: ChatMessage;
  latestUserText: string;
}): ApiMessage[] {
  const { systemContent, history, latestUser, latestUserText } = options;

  const prior = history
    .filter((m) => m.id !== latestUser.id && (m.role === 'user' || m.role === 'assistant'))
    .filter((m) => m.content.trim().length > 0 || (m.images && m.images.length > 0));

  const trimmed = selectHistoryForApi(prior);

  // 仅最近 2 条历史 user 保留原图；更早的带图消息只保留文字（OCR 已在 content 中）
  const imageUserIds = trimmed
    .filter((m) => m.role === 'user' && m.images && m.images.length > 0)
    .slice(-2)
    .map((m) => m.id);
  const keepImage = new Set(imageUserIds);

  const apiMessages: ApiMessage[] = [{ role: 'system', content: systemContent }];

  for (const m of trimmed) {
    if (m.role === 'user' && m.images && m.images.length > 0 && keepImage.has(m.id)) {
      apiMessages.push({
        role: 'user',
        content: [
          { type: 'text', text: m.content || '（见附图）' },
          ...m.images.map((img) => ({
            type: 'image_url' as const,
            image_url: { url: img.dataUrl, detail: 'high' as const },
          })),
        ],
      });
    } else {
      apiMessages.push({ role: m.role, content: m.content });
    }
  }

  if (latestUser.images && latestUser.images.length > 0) {
    apiMessages.push({
      role: 'user',
      content: [
        { type: 'text', text: latestUserText },
        ...latestUser.images.map((img) => ({
          type: 'image_url' as const,
          image_url: { url: img.dataUrl, detail: 'high' as const },
        })),
      ],
    });
  } else {
    apiMessages.push({ role: 'user', content: latestUserText });
  }

  return apiMessages;
}
