import type { AssistantToolMessage } from './agent-tools';
import { fetchSearchJson, SearchRequestError } from './search-request';

// 为部署端处理和客户端接收留出余量。各次连接、读取及退避共用本轮预算。
export const TOOL_PLAN_BUDGET_MS = 22_000;
const ATTEMPT_MS = 11_000;
const MAX_ATTEMPTS = 3;
const transientStatus = new Set([408, 429, 500, 502, 503, 504]);

interface PlanResponse {
  choices?: Array<{ finish_reason?: string; message?: AssistantToolMessage }>;
}

function waitForRetry(signal: AbortSignal, delayMs: number) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, delayMs);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}

/** 只重试这一轮规划，已完成的工具和文献检索不会重放。 */
export async function requestToolPlan(apiUrl: string, apiKey: string, payload: Record<string, unknown>,
  signal: AbortSignal, deadline: number) {
  const init: RequestInit = {
    method: 'POST', redirect: 'error', signal,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(payload),
  };
  for (let attempt = 1; ; attempt++) {
    const start = Date.now();
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    if (start >= deadline) throw SearchRequestError.fromReason(504, 'timeout');
    try {
      const data = await fetchSearchJson<PlanResponse>(apiUrl, init, Math.min(ATTEMPT_MS, deadline - start));
      const choice = data?.choices?.[0];
      const message = choice?.message;
      if (choice?.finish_reason && !['stop', 'tool_calls'].includes(choice.finish_reason)) {
        throw SearchRequestError.fromReason(502, 'invalid_response');
      }
      const calls = message?.tool_calls;
      if (!message || (calls != null && !Array.isArray(calls)) ||
          calls?.some(call => typeof call?.id !== 'string' || !call.id.trim() ||
            typeof call.function?.name !== 'string' || !call.function.name.trim() ||
            typeof call.function.arguments !== 'string') ||
          (!calls?.length && (typeof message.content !== 'string' || !message.content.trim()))) {
        throw SearchRequestError.fromReason(502, 'invalid_response');
      }
      return { message, attempts: attempt };
    } catch (err) {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      if (!(err instanceof SearchRequestError)) throw err;
      const now = Date.now();
      const transient = err.reason === 'connection' || err.reason === 'timeout' ||
        (err.receivedHttp && transientStatus.has(err.status));
      const delay = Math.max((err.retryAt ?? 0) - now,
        (err.status === 429 ? 1200 : 450) * 2 ** (attempt - 1) + Math.floor(Math.random() * 200));
      const retry = transient && attempt < MAX_ATTEMPTS && now + delay + 1500 <= deadline;
      // 不记录输入、模型返回文本、接口地址或密钥。
      console.warn('[ToolRound]', {
        attempt, upstreamStatus: err.receivedHttp ? err.status : null, reason: err.reason ?? 'http',
        elapsedMs: now - start, retryInMs: retry ? delay : null,
      });
      if (!retry) throw err;
      await waitForRetry(signal, delay);
    }
  }
}
