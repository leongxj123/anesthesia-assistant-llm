import { searchPubMed } from '@/lib/pubmed';
import { searchErrorResponse, SearchRequestError } from '@/lib/search-request';

export const runtime = 'edge';

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    req.signal.throwIfAborted();
    const query = typeof body?.query === 'string' ? body.query.trim() : '';
    if (!query) return Response.json({ error: 'PubMed 检索词不能为空' }, { status: 400 });
    const maxResults = Number.isInteger(body.maxResults)
      ? Math.max(1, Math.min(20, body.maxResults))
      : 8;
    return Response.json(await searchPubMed(query, maxResults, req.signal));
  } catch (error) {
    const response = searchErrorResponse(error, 'PubMed 检索');
    if (error instanceof SearchRequestError && error.retryAt) {
      const seconds = Math.ceil((error.retryAt - Date.now()) / 1000);
      if (seconds > 0) response.headers.set('Retry-After', String(seconds));
    }
    return response;
  }
}
