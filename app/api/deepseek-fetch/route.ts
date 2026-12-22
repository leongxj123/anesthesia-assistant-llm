import { fetchSearchJson, publicPageUrl, SearchRequestError, searchErrorResponse } from '@/lib/search-request';

export const runtime = 'edge';

const FETCH_URL = 'https://api.deepseek.com/v1/tools/fetch';

/** DeepSeek 网页抓取 @see https://api-docs.deepseek.com/zh-cn/guides/search */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const key = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
    const apiKey = key || process.env.DEEPSEEK_API_KEY?.trim();
    const url = typeof body?.url === 'string' ? body.url.trim() : '';

    if (!apiKey) throw SearchRequestError.fromReason(400, 'missing_key');
    if (!publicPageUrl(url)) throw SearchRequestError.fromReason(400, 'invalid_url');

    const data = await fetchSearchJson<{ title?: string; content?: string; error?: unknown }>(
      FETCH_URL,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ url }),
        signal: req.signal,
      },
      15_000
    );
    if (data?.error) throw SearchRequestError.fromReason(502, 'fetch_failed');
    if (typeof data?.content !== 'string' || !data.content.trim()) throw SearchRequestError.fromReason(502, 'empty_page');
    return Response.json({
      title: typeof data.title === 'string' ? data.title : '',
      content: data.content,
    });
  } catch (err) {
    return searchErrorResponse(err, 'DeepSeek 网页抓取');
  }
}
