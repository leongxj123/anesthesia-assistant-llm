import { modelEndpoint } from '@/lib/model-endpoint';
export const runtime = 'nodejs';
export const maxDuration = 30;

/**
 * 非流式连通性探测：发一条极短 completion，供设置页「测试连接」使用。
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { apiUrl, apiKey } = modelEndpoint(body);
    const model = body.model || 'deepseek-chat';

    if (!apiKey) {
      return Response.json({ ok: false, error: '未配置 API Key' }, { status: 400 });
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
        messages: [{ role: 'user', content: 'ping' }],
        stream: false,
        max_tokens: 8,
        temperature: 0,
      }),
      signal: req.signal,
    });

    if (!upstream.ok) {
      void upstream.body?.cancel().catch(() => {});
      return Response.json(
        { ok: false, error: `HTTP ${upstream.status}` },
        { status: upstream.status }
      );
    }

    const data = await upstream.json();
    const reply = String(data.choices?.[0]?.message?.content || '').trim();
    return Response.json({
      ok: true,
      model: data.model || model,
      preview: reply.slice(0, 80) || '(空响应但接口可达)',
    });
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      return Response.json({ ok: false, error: 'aborted' }, { status: 499 });
    }
    return Response.json({ ok: false, error: '无法连接模型服务' }, { status: 502 });
  }
}
