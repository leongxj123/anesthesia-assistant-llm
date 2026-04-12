export const runtime = 'edge';

interface PubMedArticle {
  pmid: string;
  title: string;
  authors: string[];
  journal: string;
  date: string;
  link: string;
}

/**
 * Search PubMed via NCBI E-utilities (free, no API key required).
 * Uses esearch to find PMIDs, then esummary to get article details.
 */
async function searchPubMed(query: string, maxResults = 8): Promise<PubMedArticle[]> {
  // Step 1: Search for PMIDs
  const searchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=${encodeURIComponent(query)}&retmax=${maxResults}&sort=relevance&retmode=json`;
  const searchRes = await fetch(searchUrl);
  if (!searchRes.ok) throw new Error(`PubMed search failed: ${searchRes.status}`);

  const searchData = await searchRes.json();
  const idList: string[] = searchData?.esearchresult?.idlist || [];
  if (idList.length === 0) return [];

  // Step 2: Get article summaries
  const ids = idList.join(',');
  const summaryUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${ids}&retmode=json`;
  const summaryRes = await fetch(summaryUrl);
  if (!summaryRes.ok) throw new Error(`PubMed summary failed: ${summaryRes.status}`);

  const summaryData = await summaryRes.json();
  const result = summaryData?.result;
  if (!result) return [];

  const articles: PubMedArticle[] = [];
  for (const pmid of idList) {
    const article = result[pmid];
    if (!article) continue;

    const authors = (article.authors || [])
      .slice(0, 5)
      .map((a: { name?: string }) => a.name || '')
      .filter(Boolean);

    articles.push({
      pmid,
      title: article.title || '',
      authors,
      journal: article.fulljournalname || article.source || '',
      date: article.pubdate || '',
      link: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
    });
  }

  return articles;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const query = body.query || '';
    const maxResults = body.maxResults || 8;

    if (!query.trim()) {
      return new Response(JSON.stringify({ error: 'Query is required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const articles = await searchPubMed(query, maxResults);

    return new Response(JSON.stringify({ articles }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'PubMed search error';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
