import { modelEndpoint } from '@/lib/model-endpoint';
import { SearchRequestError, searchErrorResponse } from '@/lib/search-request';
import { requestToolPlan, TOOL_PLAN_BUDGET_MS } from '@/lib/tool-round-upstream';

// 和流式回答采用同一运行环境，避免规划请求单独走另一条出站网络。
export const runtime = 'nodejs';
export const maxDuration = 30;

/**
 * 非流式一轮 Tool Call 对话（供 Agent 循环使用）
 * @see https://api-docs.deepseek.com/zh-cn/guides/tool_calls
 */
export async function POST(req: Request) {
  const deadline = Date.now() + TOOL_PLAN_BUDGET_MS;
  try {
    const body = await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return Response.json({ error: '请求格式有误' }, { status: 400 });
    }
    const { apiUrl, apiKey } = modelEndpoint(body);
    const model = typeof body.model === 'string' && body.model.trim() || 'deepseek-chat';
    const messages = body.messages;
    const tools = body.tools;

    if (!apiKey) throw SearchRequestError.fromReason(400, 'missing_key');
    if (!Array.isArray(messages) || messages.length === 0) {
      return Response.json({ error: '缺少 messages' }, { status: 400 });
    }

    const payload: Record<string, unknown> = {
      model,
      messages,
      stream: false,
      temperature: typeof body.temperature === 'number' ? body.temperature : 0.2,
    };
    if (Array.isArray(tools) && tools.length > 0) {
      payload.tools = tools;
    }

    // 规划器只返回工具或结束标记，后续轮次不携带思考内容。自定义兼容接口不附加厂商参数。
    if (/^https:\/\/api\.deepseek\.com\/(?:v1\/)?chat\/completions\/?$/i.test(apiUrl) &&
        /^deepseek-(?:chat|flash|v4-flash|v4-pro)$/i.test(model)) {
      payload.thinking = { type: 'disabled' };
    }

    const { message, attempts } = await requestToolPlan(apiUrl, apiKey, payload, req.signal, deadline);
    return Response.json({ message }, {
      headers: { 'Cache-Control': 'no-store', 'X-Tool-Attempts': String(attempts) },
    });
  } catch (err) {
    const response = searchErrorResponse(err, '检索规划');
    response.headers.set('Cache-Control', 'no-store');
    if (err instanceof SearchRequestError && err.retryAt && err.retryAt > Date.now()) {
      response.headers.set('Retry-After', String(Math.ceil((err.retryAt - Date.now()) / 1000)));
    }
    return response;
  }
}
