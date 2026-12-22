import { modelEndpoint } from '@/lib/model-endpoint';
// Node 运行时可在浏览器中途取消 SSE 时正常结束连接，避免本地 Edge 适配器抛出 ECONNRESET。
export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { apiUrl, apiKey } = modelEndpoint(body);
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
      redirect: 'error',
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
      void upstream.body?.cancel().catch(() => {});
      return Response.json({ error: '生成请求失败' }, { status: upstream.status });
    }
    if (!upstream.body) return Response.json({ error: '未收到生成内容' }, { status: 502 });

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
    return Response.json({ error: '生成服务暂时不可用' }, { status: 502 });
  }
}
