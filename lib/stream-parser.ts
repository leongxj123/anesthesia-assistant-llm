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
    callbacks.onError('无法读取响应流');
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let finished = false;

  const finish = () => {
    if (finished) return;
    finished = true;
    callbacks.onDone();
  };

  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  if (signal) {
    if (signal.aborted) {
      onAbort();
      finish();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    while (true) {
      if (signal?.aborted) {
        finish();
        return;
      }

      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(':')) continue;
        if (!trimmed.startsWith('data:')) continue;

        const data = trimmed.slice(5).trim();
        if (data === '[DONE]') {
          finish();
          return;
        }

        try {
          const parsed = JSON.parse(data);
          const choice = parsed.choices?.[0];
          if (!choice) continue;

          if (choice.delta?.citations && callbacks.onCitations) {
            callbacks.onCitations(
              choice.delta.citations.map(
                (c: { title?: string; link?: string; date?: string; authors?: string[] }) => ({
                  title: c.title || '',
                  link: c.link || '',
                  date: c.date,
                  authors: c.authors,
                })
              )
            );
          }

          if (choice.delta?.reasoning_content && callbacks.onReasoning) {
            callbacks.onReasoning(choice.delta.reasoning_content);
          }

          if (choice.delta?.content) {
            callbacks.onContent(choice.delta.content);
          }

          if (choice.finish_reason === 'stop' || choice.finish_reason === 'tool_calls') {
            finish();
            return;
          }
        } catch {
          // Skip unparseable lines
        }
      }
    }
    finish();
  } catch (err) {
    if (signal?.aborted) {
      finish();
      return;
    }
    callbacks.onError(err instanceof Error ? err.message : '流解析错误');
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort);
    try {
      reader.releaseLock();
    } catch {
      /* already canceled */
    }
  }
}
