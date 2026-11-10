export const runtime = 'edge';

const SEARCH_URL = 'https://api.deepseek.com/v1/tools/search';

/**
 * DeepSeek 官方网页搜索（联网检索）
 * @see https://api-docs.deepseek.com/zh-cn/guides/search
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const apiKey = body.apiKey || process.env.DEEPSEEK_API_KEY || '';
    const query = String(body.query || '').trim().slice(0, 128);
    const oriQuestion = String(body.ori_question || body.oriQuestion || '')
      .trim()
      .slice(0, 128);
    const count = Math.min(Math.max(Number(body.count) || 8, 1), 20);

    if (!apiKey) {
      return Response.json({ error: '未配置 DeepSeek API Key' }, { status: 400 });
    }
    if (!query) {
      return Response.json({ error: '缺少搜索词' }, { status: 400 });
    }

    const payload: Record<string, unknown> = {
      query,
      count,
      need_content: false,
    };
    if (oriQuestion) payload.ori_question = oriQuestion;

    const upstream = await fetch(SEARCH_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      return Response.json(
        { error: `DeepSeek Search 失败: ${upstream.status} - ${errText.slice(0, 300)}` },
        { status: upstream.status }
      );
    }

    const data = await upstream.json();
    const results = Array.isArray(data.results) ? data.results : [];

    const articles = results.map(
      (r: {
        title?: string;
        url?: string;
        date?: string | null;
        summary?: string;
        snippet?: string;
        site_name?: string | null;
        authority?: number;
        rerank_score?: number;
      }) => ({
        title: r.title || '无标题',
        link: r.url || '',
        date: r.date || undefined,
        journal: r.site_name || undefined,
        snippet: r.summary || r.snippet || '',
        source: 'deepseek' as const,
        authority: r.authority,
        rerank_score: r.rerank_score,
      })
    );

    return Response.json({ articles, rawCount: results.length });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return Response.json({ error: message }, { status: 500 });
  }
}
