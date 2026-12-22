// 浏览器只认本机接口约定的原因码，不渲染上游错误正文或自定义响应头中的文字。
const reasons = {
  missing_key: '尚未配置 DeepSeek API Key',
  invalid_url: '文献链接无效',
  empty_page: '未取得可用正文',
  fetch_failed: '抓取服务未能读取该页',
  timeout: '等待响应超时',
  connection: '网络连接失败',
  invalid_response: '响应格式异常',
};
type Reason = keyof typeof reasons;

/** 文献定位不能依赖账号、签名或访问凭证，禁止将这类地址发给网页读取服务。 */
export function publicPageUrl(value: string) {
  if (value.length > 8192 || !/^https?:\/\//i.test(value)) return;
  try {
    const url = new URL(value);
    const fragment = url.hash.slice(1).split('?').at(-1);
    const parameters = [...url.searchParams.keys(),
      ...(fragment?.includes('=') ? new URLSearchParams(fragment).keys() : [])];
    if (url.username || url.password || !url.hostname.includes('.') ||
      /\.(?:local|internal|lan|localhost|home)$/i.test(url.hostname) ||
      /^\d+(?:\.\d+){3}$/.test(url.hostname) ||
      parameters.some(key => /token|secret|key|auth|sig(nature)?$|credential|password/i.test(key))) return;
    return url;
  } catch {
    return;
  }
}

/** 只接收适合转发给用户的简短提示，不能传入上游正文、检索词或密钥。 */
export class SearchRequestError extends Error {
  constructor(readonly status: number, message: string, readonly retryAt?: number,
    readonly reason?: Reason, readonly receivedHttp = false) {
    super(message);
    this.name = 'SearchRequestError';
  }

  static fromReason(status: number, reason: Reason) {
    return new SearchRequestError(status, reasons[reason], undefined, reason);
  }
}

/** Retry-After 可以是秒数或 HTTP 日期，只保留时间，不向调用方暴露上游响应。 */
function parseRetryAt(value: string | null) {
  if (!value) return;
  const raw = value.trim();
  const when = /^\d+$/.test(raw) ? Date.now() + Number(raw) * 1000
    : /^[A-Za-z]{3}/.test(raw) ? Date.parse(raw) : NaN;
  return Number.isSafeInteger(when) ? when : undefined;
}

const httpReasons: Record<number, string> = {
  400: '请求参数有误',
  401: '鉴权失败，请检查 API Key',
  402: '账户可用额度不足',
  403: '访问被拒绝，请检查权限',
  404: '未找到请求的资源',
  408: '请求超时',
  410: '资源已移除',
  413: '内容过大',
  415: '不支持此内容格式',
  422: '无法处理该内容',
  429: '请求过于频繁，请稍后重试',
  500: '服务处理请求时出错',
  502: '上游网关错误',
  503: '上游服务暂时不可用',
  504: '上游网关超时',
};

/** operation 必须使用收到的 signal，限时覆盖连接与完整读取响应正文。 */
export async function withSearchTimeout<T>(
  signal: AbortSignal | null | undefined,
  timeoutMs: number,
  operation: (bounded: AbortSignal) => Promise<T>
): Promise<T> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  if (timeoutMs <= 0) throw SearchRequestError.fromReason(504, 'timeout');
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, timeoutMs);
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const value = await operation(controller.signal);
    if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return value;
  } catch (err) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (controller.signal.aborted) throw SearchRequestError.fromReason(504, 'timeout');
    if (err instanceof Error && err.name === 'AbortError') throw err;
    if (err instanceof SearchRequestError) throw err;
    throw SearchRequestError.fromReason(502, 'connection');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export async function fetchSearchText(
  url: string, init: RequestInit, timeoutMs: number
): Promise<string> {
  return withSearchTimeout(init.signal, timeoutMs, async (signal) => {
    const response = await fetch(url, { ...init, cache: 'no-store', signal });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      const retryAt = response.status === 429 || response.status === 503
        ? parseRetryAt(response.headers.get('Retry-After')) : undefined;
      const code = url.startsWith('/api/') && response.headers.get('X-Search-Reason');
      const reason = code && Object.hasOwn(reasons, code) ? code as Reason : undefined;
      const message = reason ? reasons[reason] : httpReasons[response.status] || '请求未成功';
      throw new SearchRequestError(response.status, message, retryAt, reason, true);
    }
    return response.text();
  });
}

export async function fetchSearchJson<T>(
  url: string, init: RequestInit, timeoutMs: number
): Promise<T> {
  const text = await fetchSearchText(url, init, timeoutMs);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw SearchRequestError.fromReason(502, 'invalid_response');
  }
}

export function searchErrorResponse(err: unknown, label: string): Response {
  if (err instanceof Error && err.name === 'AbortError') {
    return Response.json({ error: 'aborted' }, { status: 499 });
  }
  const problem = err instanceof SearchRequestError
    ? err
    : err instanceof SyntaxError
      ? new SearchRequestError(400, '请求格式有误')
      : new SearchRequestError(500, '处理检索结果时出错');
  return Response.json({ error: `${label}失败，${problem.message}` }, {
    status: problem.status,
    headers: problem.reason ? { 'X-Search-Reason': problem.reason } : undefined,
  });
}
