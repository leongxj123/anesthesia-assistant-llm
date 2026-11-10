export const runtime = 'edge';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const apiUrl = body.apiUrl || process.env.DEEPSEEK_API_URL || 'https://api.deepseek.com/v1/chat/completions';
    const apiKey = body.apiKey || process.env.DEEPSEEK_API_KEY || '';
    const model = body.model || 'deepseek-chat';
    const temperature = typeof body.temperature === 'number' ? body.temperature : 0.3;

    if (!apiKey) {
      return new Response(JSON.stringify({ error: '未配置API Key，请在设置中添加或联系管理员配置默认Key' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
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
        stream: true,
        temperature,
      }),
      signal: req.signal,
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      return new Response(JSON.stringify({ error: `API请求失败: ${upstream.status} - ${errText}` }), {
        status: upstream.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(upstream.body, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      },
    });
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      return new Response(JSON.stringify({ error: 'aborted' }), {
        status: 499,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const message = err instanceof Error ? err.message : 'Unknown error';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
