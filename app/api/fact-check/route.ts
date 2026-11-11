export const runtime = 'edge';

/**
 * 非流式事实/数字复核。低温、禁止发明数值。
 * body: { messages, apiUrl?, apiKey?, model? }
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const apiUrl =
      body.apiUrl || process.env.DEEPSEEK_API_URL || 'https://api.deepseek.com/v1/chat/completions';
    const apiKey = body.apiKey || process.env.DEEPSEEK_API_KEY || '';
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

    const upstream = await fetch(apiUrl, {
      method: 'POST',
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
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      return Response.json(
        { error: `复核请求失败: ${upstream.status} - ${errText.slice(0, 400)}` },
        { status: upstream.status }
      );
    }

    const data = (await upstream.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content ?? '';
    return Response.json({ content });
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      return Response.json({ error: 'aborted' }, { status: 499 });
    }
    const message = err instanceof Error ? err.message : 'Unknown error';
    return Response.json({ error: message }, { status: 500 });
  }
}
