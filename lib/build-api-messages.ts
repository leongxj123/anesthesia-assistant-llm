import { ApiMessage, ChatMessage } from './types';
import { MAX_HISTORY_MESSAGES } from './constants';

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

  const trimmed = prior.slice(-MAX_HISTORY_MESSAGES);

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
