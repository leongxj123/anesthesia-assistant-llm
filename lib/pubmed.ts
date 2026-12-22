import { normalizeDoi } from './citation-quality';
import { fetchSearchJson, fetchSearchText, SearchRequestError } from './search-request';
import type { Citation } from './types';

const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';
const MAX_REQUEST_MS = 6_000;
const MIN_RETRY_MS = 1_000;
let nextRequestAt = 0;
let cooldown: { until: number; error: SearchRequestError } | undefined;

// NCBI 无 API Key 时每秒最多 3 次。当前实例的所有检索阶段共用间隔与冷却时间。
async function reserveRequest(signal: AbortSignal, deadline: number) {
  for (;;) {
    signal.throwIfAborted();
    const now = Date.now();
    if (cooldown && cooldown.until > now && cooldown.until + MIN_RETRY_MS > deadline) {
      throw cooldown.error;
    }
    const start = Math.max(nextRequestAt, cooldown?.until ?? 0);
    if (Math.max(now, start) >= deadline) throw new SearchRequestError(504, '请求排队超时');
    if (now >= start) {
      // 刚恢复时放慢发起速度，避免排队的检索集中发出后立即再次限流。
      nextRequestAt = now + (cooldown && now < cooldown.until + 10_000 ? 700 : 450);
      return Math.min(MAX_REQUEST_MS, deadline - now);
    }
    await new Promise<void>((resolve, reject) => {
      const cancel = () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', cancel);
        resolve();
      }, start - now);
      signal.addEventListener('abort', cancel, { once: true });
    });
  }
}

function baseCitation(pmid: string, title: string): Citation {
  return { pmid, title, source: 'pubmed', link: 'https://pubmed.ncbi.nlm.nih.gov/' + pmid + '/' };
}

// EFetch rettype=medline&retmode=text。字段可重复，续行缩进 6 列。
// https://pubmed.ncbi.nlm.nih.gov/help/#pubmed-format
export function parsePubMedRecords(text: string): Map<string, Citation> {
  const records = new Map<string, Citation>();
  for (const block of text.trim().split(/\r?\n(?=PMID\s*-)/)) {
    const fields = new Map<string, string[]>();
    let current: string[] | undefined;
    for (const line of block.split(/\r?\n/)) {
      if (/^ {6}/.test(line) && current?.length) {
        current[current.length - 1] += ' ' + line.trim();
        continue;
      }
      const field = line.match(/^([A-Z0-9]{2,4})\s*-\s*(.*)$/);
      current = undefined;
      if (!field) continue;
      const [, name, value] = field;
      current = fields.get(name) || [];
      current.push(value.trim());
      fields.set(name, current);
    }
    const first = (name: string) => fields.get(name)?.[0];
    const pmid = first('PMID');
    const title = first('TI') || first('BTI');
    if (!pmid || !/^\d+$/.test(pmid) || !title) continue;
    const abstract = fields.get('AB')?.filter(Boolean).join('\n');
    const ids = [...(fields.get('AID') || []), ...(fields.get('LID') || [])];
    const doi = ids.find((id) => /\[doi\]$/i.test(id))?.replace(/\s*\[doi\]$/i, '');
    records.set(pmid, {
      ...baseCitation(pmid, title),
      journal: first('JT') || first('TA'),
      authors: (fields.get('AU') || fields.get('FAU') || fields.get('CN'))?.slice(0, 5),
      date: first('DP') || first('DEP'),
      publicationTypes: fields.get('PT')?.filter(Boolean),
      doi: normalizeDoi(doi) || undefined,
      abstract: abstract || undefined,
      snippet: abstract?.slice(0, 1200) || undefined,
    });
  }
  return records;
}

type PubMedSummary = {
  title?: string;
  authors?: { name?: string }[];
  articleids?: { idtype?: string; value?: string }[];
  elocationid?: string;
  fulljournalname?: string;
  source?: string;
  pubdate?: string;
  epubdate?: string;
  pubtype?: string[];
};

function parseSummary(pmid: string, summary?: PubMedSummary): Citation | undefined {
  if (typeof summary?.title !== 'string' || !summary.title.trim()) return;
  const clean = (value: unknown) => typeof value === 'string' ? value.trim() : '';
  const doi = Array.isArray(summary.articleids)
    ? summary.articleids.find((item) => item?.idtype === 'doi')?.value
    : undefined;
  return {
    ...baseCitation(pmid, summary.title.trim()),
    authors: Array.isArray(summary.authors)
      ? summary.authors.map((a) => clean(a?.name)).filter(Boolean).slice(0, 5)
      : undefined,
    journal: clean(summary.fulljournalname) || clean(summary.source),
    date: clean(summary.pubdate) || clean(summary.epubdate),
    doi: normalizeDoi(clean(doi) || clean(summary.elocationid)) || undefined,
    publicationTypes: Array.isArray(summary.pubtype) ? summary.pubtype.map(clean).filter(Boolean) : undefined,
  };
}

export async function searchPubMed(query: string, maxResults: number, signal: AbortSignal) {
  const deadline = Date.now() + 18_000;
  const init = { signal, cache: 'no-store' as const };
  // 一次检索（ESearch、EFetch、ESummary 合计）最多额外发两次，不延长总时限。
  let retries = 0;
  async function request<T>(run: (timeout: number) => Promise<T>): Promise<T> {
    for (;;) {
      const timeout = await reserveRequest(signal, deadline);
      try {
        return await run(timeout);
      } catch (err) {
        signal.throwIfAborted();
        if (!(err instanceof SearchRequestError) || (err.status !== 429 && err.status !== 503)) throw err;
        const base = err.status === 429 ? 1_200 : 800;
        const until = Math.max(err.retryAt ?? 0, Date.now() + base * 2 ** retries) + Math.floor(Math.random() * 250);
        if (!cooldown || until > cooldown.until) {
          cooldown = { until, error: new SearchRequestError(err.status, err.message, until) };
        }
        if (retries >= 2 || cooldown.until + MIN_RETRY_MS > deadline) throw cooldown.error;
        retries++;
      }
    }
  }
  const search = await request(timeout => fetchSearchJson<{ esearchresult?: { idlist?: string[] } }>(
    EUTILS + 'esearch.fcgi',
    {
      ...init,
      method: 'POST',
      body: new URLSearchParams({
        db: 'pubmed', term: query, sort: 'relevance', retmode: 'json', retmax: String(maxResults),
      }),
    },
    timeout
  ));
  const rawIds = search?.esearchresult?.idlist;
  if (!Array.isArray(rawIds)) throw new SearchRequestError(502, '检索结果格式异常');
  if (!rawIds.length) return { articles: [] };
  const ids = [...new Set(rawIds.filter((id) => typeof id === 'string' && /^\d+$/.test(id)))].slice(0, maxResults);
  if (!ids.length) throw new SearchRequestError(502, '文献编号无效');

  let records = new Map<string, Citation>();
  try {
    const text = await request(timeout => fetchSearchText(
      EUTILS + 'efetch.fcgi?db=pubmed&rettype=medline&retmode=text&id=' + ids.join(','),
      init,
      timeout
    ));
    records = parsePubMedRecords(text);
  } catch (err) {
    signal.throwIfAborted();
    if (!(err instanceof SearchRequestError)) throw err;
    if (err.status === 429) throw err;
  }

  // EFetch 整批出错或只返回部分 PMID 时，只查缺失条目的书目信息，不丢弃已经取得的摘要。
  const missing = ids.filter((id) => !records.has(id));
  if (missing.length) {
    try {
      const data = await request(timeout => fetchSearchJson<{ result?: Record<string, PubMedSummary> }>(
        EUTILS + 'esummary.fcgi?db=pubmed&retmode=json&id=' + missing.join(','),
        init,
        timeout
      ));
      for (const id of missing) {
        const citation = parseSummary(id, data?.result?.[id]);
        if (citation) records.set(id, citation);
      }
    } catch (err) {
      signal.throwIfAborted();
      if (!ids.some((id) => records.has(id))) throw err;
    }
  }
  signal.throwIfAborted();
  const articles = ids.flatMap((id) => records.get(id) ?? []);
  if (!articles.length) throw new SearchRequestError(502, '未能获取匹配文献的详情');
  const warnings: string[] = [];
  if (articles.length < ids.length) warnings.push('部分 PubMed 文献详情未能获取');
  const metadataOnly = articles.filter((article) => !article.abstract).length;
  if (metadataOnly) warnings.push('PubMed 有 ' + metadataOnly + ' 条仅含书目信息，未取得摘要');
  return { articles, warnings };
}
