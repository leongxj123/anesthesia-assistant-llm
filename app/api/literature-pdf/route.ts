import { readLiteraturePdf } from '@/lib/literature-pdf';
import { SearchRequestError, searchErrorResponse } from '@/lib/search-request';

export const runtime = 'nodejs';

async function readInput(req: Request) {
  const reader = req.body?.getReader();
  if (!reader || !/^application\/json\b/i.test(req.headers.get('content-type') || '')) {
    throw new SearchRequestError(400, '请提供文献地址');
  }
  const bytes: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 8192) {
      void reader.cancel().catch(() => {});
      throw new SearchRequestError(413, '文献地址过长');
    }
    bytes.push(value);
  }
  const body = JSON.parse(Buffer.concat(bytes, size).toString('utf8'));
  if (typeof body?.url !== 'string') throw new SearchRequestError(400, '请提供文献地址');
  return { url: body.url, page: body.page };
}

export async function POST(req: Request) {
  try {
    const { url, page } = await readInput(req);
    const paper = await readLiteraturePdf(url, req.signal, page);
    return Response.json(paper, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return searchErrorResponse(err, '文献原文读取');
  }
}
