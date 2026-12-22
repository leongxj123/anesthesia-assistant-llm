import { modelEndpoint } from '@/lib/model-endpoint';
import { fetchSearchJson, SearchRequestError, searchErrorResponse } from '@/lib/search-request';
import type { AssistantToolMessage } from '@/lib/agent-tools';

export const runtime = 'edge';

/**
 * 非流式一轮 Tool Call 对话（供 Agent 循环使用）
 * @see https://api-docs.deepseek.com/zh-cn/guides/tool_calls
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { apiUrl, apiKey } = modelEndpoint(body);
    const model = body.model || 'deepseek-chat';
    const messages = body.messages;
    const tools = body.tools;

    if (!apiKey) {
      return Response.json({ error: '未配置 API Key' }, { status: 400 });
    }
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

    const data = await fetchSearchJson<{ choices?: Array<{ finish_reason?: string; message?: AssistantToolMessage }> }>(
      apiUrl,
      {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: req.signal,
      },
      30_000
    );
    const choice = data?.choices?.[0];
    if (choice?.finish_reason && !['stop', 'tool_calls'].includes(choice.finish_reason)) {
      throw new SearchRequestError(502, '检索计划未正常结束');
    }
    const message = choice?.message;
    if (!message || (message.tool_calls != null && !Array.isArray(message.tool_calls)) ||
        (!message.tool_calls?.length && (typeof message.content !== 'string' || !message.content.trim()))) {
      throw new SearchRequestError(502, '模型未返回有效的检索计划或结束标记');
    }
    return Response.json({ message });
  } catch (err) {
    return searchErrorResponse(err, '检索规划');
  }
}
