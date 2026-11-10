export const runtime = 'edge';

/**
 * 非流式一轮 Tool Call 对话（供 Agent 循环使用）
 * @see https://api-docs.deepseek.com/zh-cn/guides/tool_calls
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const apiUrl = body.apiUrl || process.env.DEEPSEEK_API_URL || 'https://api.deepseek.com/v1/chat/completions';
    const apiKey = body.apiKey || process.env.DEEPSEEK_API_KEY || '';
    const model = body.model || 'deepseek-chat';
    const messages = body.messages;
    const tools = body.tools;

    if (!apiKey) {
      return Response.json({ error: '未配置 API Key' }, { status: 400 });
    }
    if (!Array.isArray(messages) || messages.length === 0) {
      return Response.json({ error: '缺少 messages' }, { status: 400 });
    }
    if (!Array.isArray(tools) || tools.length === 0) {
      return Response.json({ error: '缺少 tools' }, { status: 400 });
    }

    const payload: Record<string, unknown> = {
      model,
      messages,
      tools,
      stream: false,
      temperature: typeof body.temperature === 'number' ? body.temperature : 0.2,
    };

    const upstream = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: req.signal,
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      return Response.json(
        { error: `Tool round 失败: ${upstream.status} - ${errText.slice(0, 400)}` },
        { status: upstream.status }
      );
    }

    const data = await upstream.json();
    return Response.json({ message: data.choices?.[0]?.message || null, raw: data });
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      return Response.json({ error: 'aborted' }, { status: 499 });
    }
    const message = err instanceof Error ? err.message : 'Unknown error';
    return Response.json({ error: message }, { status: 500 });
  }
}
