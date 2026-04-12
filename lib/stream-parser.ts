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
  callbacks: StreamCallbacks
) {
  const reader = response.body?.getReader();
  if (!reader) {
    callbacks.onError('无法读取响应流');
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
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
          callbacks.onDone();
          return;
        }

        try {
          const parsed = JSON.parse(data);
          const choice = parsed.choices?.[0];
          if (!choice) continue;

          // Handle Metaso citations (in delta.citations)
          if (choice.delta?.citations && callbacks.onCitations) {
            callbacks.onCitations(
              choice.delta.citations.map((c: { title?: string; link?: string; date?: string; authors?: string[] }) => ({
                title: c.title || '',
                link: c.link || '',
                date: c.date,
                authors: c.authors,
              }))
            );
          }

          // Handle Metaso highlights (skip)

          // Handle reasoning content (DeepSeek reasoner / Metaso)
          if (choice.delta?.reasoning_content && callbacks.onReasoning) {
            callbacks.onReasoning(choice.delta.reasoning_content);
          }

          // Handle regular content
          if (choice.delta?.content) {
            callbacks.onContent(choice.delta.content);
          }

          // Handle finish
          if (choice.finish_reason === 'stop') {
            callbacks.onDone();
            return;
          }
        } catch {
          // Skip unparseable lines
        }
      }
    }
    callbacks.onDone();
  } catch (err) {
    callbacks.onError(err instanceof Error ? err.message : '流解析错误');
  } finally {
    reader.releaseLock();
  }
}
