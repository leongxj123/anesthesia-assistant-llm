import { Citation } from './types';

export interface StreamCallbacks {
  onContent: (chunk: string) => void;
  onReasoning?: (chunk: string) => void;
  onCitations?: (citations: Citation[]) => void;
  onDone: () => void;
  onError: (error: string) => void;
}

export async function parseSSEStream(
  response: Response,
  callbacks: StreamCallbacks,
  signal?: AbortSignal
) {
  const reader = response.body?.getReader();
  if (!reader) {
    if (!signal?.aborted) callbacks.onError('无法读取响应流');
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let hasContent = false;
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  const resetTimeout = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { timedOut = true; cancel(); }, 90_000);
  };

  // 兼容按行发送的 OpenAI 格式。只有收到明确终止标记才能进入事实复核。
  function consume(line: string): boolean {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return false;
    const data = trimmed.slice(5).trim();
    if (!data) return false;
    if (data === '[DONE]') return true;
    const parsed = JSON.parse(data);
    if (parsed?.error) throw new Error('上游返回生成错误');
    const choice = parsed?.choices?.[0];
    if (!choice) return false;
    const delta = choice.delta;
    if (Array.isArray(delta?.citations)) callbacks.onCitations?.(delta.citations);
    if (typeof delta?.reasoning_content === 'string') callbacks.onReasoning?.(delta.reasoning_content);
    if (typeof delta?.content === 'string' && delta.content) {
      if (delta.content.trim()) hasContent = true;
      callbacks.onContent(delta.content);
    }
    if (choice.finish_reason === 'length') throw new Error('达到生成长度上限');
    if (choice.finish_reason && choice.finish_reason !== 'stop') throw new Error('生成未正常结束');
    return choice.finish_reason === 'stop';
  }

  signal?.addEventListener('abort', cancel, { once: true });
  let complete = false;
  let error = '响应提前结束';
  try {
    if (signal?.aborted) return;
    resetTimeout();
    while (!complete && !signal?.aborted) {
      const { done, value } = await reader.read();
      if (signal?.aborted || timedOut) break;
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split('\n');
      buffer = done ? '' : lines.pop() || '';
      for (const line of lines) {
        if (consume(line)) { complete = true; break; }
      }
      if (done) break;
      if (lines.some((line) => line.trimStart().startsWith('data:'))) resetTimeout();
    }
  } catch (err) {
    error = err instanceof Error && err.message === '达到生成长度上限'
      ? err.message : '生成中断或响应格式异常';
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
  if (signal?.aborted) return;
  if (complete && hasContent) callbacks.onDone();
  else callbacks.onError(timedOut ? '等待回复超时' : complete ? '未收到回复正文' : error);
}
