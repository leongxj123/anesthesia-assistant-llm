export const runtime = 'edge';

const FETCH_URL = 'https://api.deepseek.com/v1/tools/fetch';

/** DeepSeek 网页抓取 @see https://api-docs.deepseek.com/zh-cn/guides/search */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const apiKey = body.apiKey || process.env.DEEPSEEK_API_KEY || '';
    const url = String(body.url || '').trim();

    if (!apiKey) {
      return Response.json({ error: '未配置 DeepSeek API Key' }, { status: 400 });
    }
    if (!/^https?:\/\//i.test(url) || url.length > 8192) {
      return Response.json({ error: '无效的 URL' }, { status: 400 });
    }

    const upstream = await fetch(FETCH_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ url }),
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      return Response.json(
        { error: `DeepSeek Fetch 失败: ${upstream.status} - ${errText.slice(0, 300)}` },
        { status: upstream.status }
      );
    }

    const data = await upstream.json();
    return Response.json({
      title: data.title || '',
      content: data.content || '',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return Response.json({ error: message }, { status: 500 });
  }
}
