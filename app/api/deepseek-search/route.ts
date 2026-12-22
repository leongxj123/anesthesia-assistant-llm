import { fetchSearchJson, publicPageUrl, SearchRequestError, searchErrorResponse } from '@/lib/search-request';

export const runtime = 'edge';

const SEARCH_URL = 'https://api.deepseek.com/v1/tools/search';

/**
 * DeepSeek 官方网页搜索（联网检索）
 * @see https://api-docs.deepseek.com/zh-cn/guides/search
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const key = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
    const apiKey = key || process.env.DEEPSEEK_API_KEY?.trim();
    const query = String(body.query || '').trim().slice(0, 128);
    const oriQuestion = String(body.ori_question || body.oriQuestion || '')
      .trim()
      .slice(0, 128);
    const count = Math.min(Math.max(Math.trunc(Number(body.count)) || 8, 1), 20);

    if (!apiKey) {
      return Response.json({ error: '未配置 DeepSeek API Key' }, { status: 400 });
    }
    if (!query) {
      return Response.json({ error: '缺少搜索词' }, { status: 400 });
    }

    const payload: Record<string, unknown> = {
      query,
      count,
      need_content: true,
    };
    if (oriQuestion) payload.ori_question = oriQuestion;

    const data = await fetchSearchJson<{ results?: unknown[]; error?: unknown }>(
      SEARCH_URL,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: req.signal,
      },
      12_000
    );
    if (data?.error || !Array.isArray(data?.results)) {
      throw new SearchRequestError(502, '上游未返回有效的搜索结果');
    }
    // 正文与候选题录分开，避免把未被选中读取的网页写入会话。
    const pageContents: Record<string, string> = {};
    const articles = data.results.slice(0, count).flatMap((item) => {
      if (!item || typeof item !== 'object') return [];
      const row = item as Record<string, unknown>;
      const text = (key: string) => typeof row[key] === 'string' ? row[key].trim() : '';
      const link = text('url');
      if (!publicPageUrl(link)) return [];
      const snippet = text('summary') || text('snippet');
      const content = text('content');
      if (content && content !== snippet && content !== text('title')) {
        pageContents[link] = content.slice(0, 6000);
      }
      return [{
        title: text('title') || '无标题',
        link,
        date: text('date') || undefined,
        journal: text('site_name') || undefined,
        snippet,
        source: 'deepseek' as const,
        authority: typeof row.authority === 'number' ? row.authority : undefined,
        rerank_score: typeof row.rerank_score === 'number' ? row.rerank_score : undefined,
      }];
    });
    if (data.results.length && !articles.length) {
      throw new SearchRequestError(502, '搜索条目缺少有效链接');
    }
    return Response.json({ articles, pageContents, rawCount: data.results.length }, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return searchErrorResponse(err, 'DeepSeek 联网搜索');
  }
}
