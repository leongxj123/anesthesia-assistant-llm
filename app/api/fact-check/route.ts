import { modelEndpoint } from '@/lib/model-endpoint';
import { fetchSearchJson, searchErrorResponse } from '@/lib/search-request';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * 非流式事实/数字复核。低温、禁止发明数值。
 * body: { messages, apiUrl?, apiKey?, model? }
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { apiUrl, apiKey } = modelEndpoint(body);
    const model = body.model || 'deepseek-chat';

    if (!apiKey) {
      return Response.json(
        { error: '未配置 API Key，请在设置中添加或联系管理员配置默认 Key' },
        { status: 400 }
      );
    }
    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      return Response.json({ error: 'messages 不能为空' }, { status: 400 });
    }

    const data = await fetchSearchJson<{
      choices?: Array<{ finish_reason?: string; message?: { content?: string } }>;
    }>(apiUrl, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: body.messages,
        stream: false,
        temperature: 0,
      }),
      signal: req.signal,
    }, 45_000);
    const choice = data?.choices?.[0];
    const content = choice?.message?.content;
    if (typeof content !== 'string' || !content.trim() ||
        (choice?.finish_reason && choice.finish_reason !== 'stop')) {
      return Response.json({ error: '未收到完整复核结果' }, { status: 502 });
    }
    return Response.json({ content });
  } catch (err: unknown) {
    return searchErrorResponse(err, '复核请求');
  }
}
