import {
  buildMetasoSearchBody,
  mapMetasoResponseToCitations,
  METASO_SCOPE_INFO,
  METASO_SEARCH_URL,
  type MetasoSearchResponse,
} from './metaso-search';
import type { Citation, MetasoScope } from './types';

// 整个 POST 共用时限，排队中的检索也计入，避免某个范围卡住其他已完成的结果。
export const METASO_BUDGET_MS = 18_000;
const ATTEMPT_MS = 7_000;
const MAX_ATTEMPTS = 3;
const TRANSIENT = new Set([408, 429, 500, 502, 503, 504]);

type Failure = {
  ok: false;
  status: number;
  upstreamStatus?: number;
  error: string;
  retryable: boolean;
  retryAfterMs?: number;
};
export type MetasoScopeResult = { ok: true; citations: Citation[] } | Failure;

function failure(status: number, error: string, retryable = TRANSIENT.has(status)): Failure {
  return { ok: false, status, error, retryable };
}

const httpErrors: Record<number, string> = {
  400: '请求参数有误，请检查检索词',
  401: '鉴权失败，请检查秘塔 API Key',
  402: '可用额度不足，请检查秘塔账户',
  403: '访问被拒绝，请检查秘塔账户权限',
  408: '请求超时',
  429: '请求过于频繁，请稍后重试',
  502: '秘塔网关错误',
  503: '秘塔服务暂时不可用',
  504: '秘塔网关超时',
};

function retryAfterMs(header: string | null): number | undefined {
  if (!header) return;
  const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : undefined;
}

// 上游错误正文可能包含检索词或凭证，只对已知原因分类，不转发原文。
function parseResponse(text: string, scope: MetasoScope): MetasoScopeResult {
  let data: MetasoSearchResponse & { errCode?: number | string; errMsg?: string };
  try {
    data = JSON.parse(text);
  } catch {
    return failure(502, '秘塔返回的内容不是有效 JSON');
  }
  const rows = data?.[METASO_SCOPE_INFO[scope].responseKey];
  const hasError = data?.error || data?.errMsg || (data?.errCode != null && Number(data.errCode) !== 0);
  const message = [data?.error, data?.errMsg, data?.message]
    .filter((v) => typeof v === 'string').join(' ');
  if (/额度不足|额度已?用[完尽]|余额不足|积分不足|次数已?耗尽|insufficient (credits|balance)|quota exceeded/i.test(message)) {
    return failure(402, httpErrors[402]);
  }
  if (/unauthorized|invalid (api[ _-]?)?key|鉴权|密钥无效/i.test(message)) {
    return failure(401, httpErrors[401]);
  }
  if (/rate.?limit|too many requests|限流|频繁/i.test(message)) return failure(429, httpErrors[429]);
  if (/timeout|timed out|超时/i.test(message)) return failure(504, httpErrors[504]);
  if (/internal error|busy|overload|过载|繁忙/i.test(message)) return failure(503, httpErrors[503]);
  // 有些错误包也带空数组，先排除业务错误。允许正常结果中的提示性 message。
  if (!hasError && Array.isArray(rows)) {
    const citations = mapMetasoResponseToCitations(data, scope);
    if (rows.length && !citations.length) return failure(502, '秘塔返回的条目缺少有效标题或链接', false);
    return { ok: true, citations };
  }
  if (!hasError && !message && data?.total === 0 && rows == null) {
    return { ok: true, citations: [] };
  }
  return failure(502, hasError || message ? '秘塔返回业务错误' : '秘塔返回的结果格式异常', false);
}

async function requestOnce(
  query: string, scope: MetasoScope, apiKey: string, signal: AbortSignal, timeoutMs: number
): Promise<MetasoScopeResult> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, timeoutMs);
  signal.addEventListener('abort', abort, { once: true });
  let response: Response | undefined;
  try {
    response = await fetch(METASO_SEARCH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      body: JSON.stringify(buildMetasoSearchBody(query, scope, 10)),
      cache: 'no-store',
      signal: controller.signal,
    });
    const { status } = response;
    let result: MetasoScopeResult;
    if (response.ok) {
      result = parseResponse(await response.text(), scope);
    } else {
      // 非成功响应只需状态码和响应头，网络中断也不应覆盖已知的鉴权或限流错误。
      void response.body?.cancel().catch(() => {});
      result = failure(status, `${httpErrors[status] || '秘塔请求失败'}（HTTP ${status}）`);
    }
    if (result.ok) return result;
    return {
      ...result,
      upstreamStatus: status,
      retryAfterMs: retryAfterMs(response.headers.get('Retry-After')),
    };
  } catch {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const problem = controller.signal.aborted
      ? failure(504, '连接秘塔超时')
      : failure(502, '与秘塔的网络连接失败');
    return { ...problem, upstreamStatus: response?.status };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

function waitForRetry(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    function abort() {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}

export async function searchMetasoScope(
  query: string, scope: MetasoScope, apiKey: string, signal: AbortSignal, deadline: number
): Promise<MetasoScopeResult> {
  for (let attempt = 1; ; attempt++) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const start = Date.now();
    const remaining = deadline - start;
    if (remaining <= 0) return failure(504, '超过本次检索时限', false);
    const result = await requestOnce(query, scope, apiKey, signal, Math.min(ATTEMPT_MS, remaining));
    if (result.ok) return result;

    const base = result.status === 429 ? 1200 : 600;
    const backoff = base * 2 ** (attempt - 1);
    const delay = Math.max(result.retryAfterMs ?? 0, backoff) + Math.floor(Math.random() * 300);
    // 预留至少 1 秒供下次请求使用，Retry-After 超出预算时不提前重发。
    const retry = result.retryable && attempt < MAX_ATTEMPTS && Date.now() + delay + 1000 <= deadline;
    console.warn('[Metaso]', {
      scope, attempt, status: result.status, upstreamStatus: result.upstreamStatus ?? null,
      reason: result.error,
      elapsedMs: Date.now() - start, retryInMs: retry ? delay : null,
    });
    // 限流未给等待时间时保留一次退避，避免下一条查询在本轮立即重打。
    if (!retry) {
      return result.status === 429 && !result.retryAfterMs
        ? { ...result, retryAfterMs: delay }
        : result;
    }
    await waitForRetry(delay, signal);
  }
}
