import {
  METASO_SEARCH_URL,
  METASO_SCOPE_INFO,
  buildMetasoSearchBody,
  formatMetasoScholarsContent,
  mapMetasoResponseToCitations,
  normalizeMetasoScopes,
  type MetasoSearchResponse,
} from '@/lib/metaso-search';
import type { Citation, MetasoScope } from '@/lib/types';

export const runtime = 'edge';

/**
 * Extract multi-query search dimensions from patient info for consultation mode.
 */
function buildMultiQueries(userInput: string): string[] {
  const queries: string[] = [];
  const trimmed = userInput.slice(0, 500);
  queries.push(trimmed);

  const diagnosisKeywords = [
    '高血压',
    '糖尿病',
    '冠心病',
    '心脏',
    '肝',
    '肾',
    '哮喘',
    'COPD',
    '慢阻肺',
    '脑梗',
    '脑卒中',
    '房颤',
    '心衰',
    '肺',
    '甲亢',
    '甲减',
    '贫血',
    '凝血',
    '血小板',
    '肥胖',
    'BMI',
    'ASA',
    '困难气道',
    '过敏',
    '嗜铬细胞瘤',
    '肺栓塞',
    '深静脉血栓',
    '主动脉夹层',
    '帕金森',
    '癫痫',
    '重症肌无力',
    '肺动脉高压',
    '心包积液',
    '前置胎盘',
    '胰腺炎',
    '肺结核',
    '气胸',
    '红斑狼疮',
    '强直性脊柱炎',
    '肝硬化',
  ];
  const surgeryKeywords = [
    '手术',
    '切除',
    '置换',
    '修补',
    '移植',
    '腔镜',
    '内镜',
    '介入',
    '剖宫产',
    '骨折',
    '固定',
    '清创',
    '引流',
  ];
  const medicationKeywords = [
    '阿司匹林',
    '华法林',
    '氯吡格雷',
    '利伐沙班',
    '肝素',
    '胰岛素',
    '二甲双胍',
    '降压药',
    '抗凝',
    '抗血小板',
    'ACEI',
    'ARB',
    'β受体',
    '他汀',
    '激素',
    '免疫抑制',
  ];

  const foundDiagnoses = diagnosisKeywords.filter((k) => userInput.includes(k));
  const foundSurgeries = surgeryKeywords.filter((k) => userInput.includes(k));
  const foundMedications = medicationKeywords.filter((k) => userInput.includes(k));

  if (foundDiagnoses.length > 0 && foundSurgeries.length > 0) {
    queries.push(
      `${foundDiagnoses.join(' ')} 患者 ${foundSurgeries.join(' ')} 麻醉注意事项 围术期管理`
    );
  }
  if (foundDiagnoses.length > 0) {
    queries.push(`${foundDiagnoses.join(' ')} 麻醉风险评估 围术期并发症`);
  }
  if (foundMedications.length > 0) {
    queries.push(`${foundMedications.join(' ')} 围术期用药管理 麻醉药物相互作用`);
  }

  return [...new Set(queries)].slice(0, 3);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
      return;
    }
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
      },
      { once: true }
    );
  });
}

/** 秘塔偶发 502/503：短重试一次，避免整轮检索空跑 */
async function fetchMetasoSearchOnce(
  query: string,
  scope: MetasoScope,
  apiKey: string,
  signal?: AbortSignal
): Promise<
  | { ok: true; scope: MetasoScope; citations: Citation[]; content: string }
  | { ok: false; scope: MetasoScope; status: number; error: string; retryable: boolean }
> {
  const upstream = await fetch(METASO_SEARCH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    },
    body: JSON.stringify(buildMetasoSearchBody(query, scope, 10)),
    signal,
  });

  const rawText = await upstream.text();
  if (!upstream.ok) {
    const retryable = upstream.status === 502 || upstream.status === 503 || upstream.status === 429;
    return {
      ok: false,
      scope,
      status: upstream.status,
      retryable,
      error: `${METASO_SCOPE_INFO[scope].label}失败: ${upstream.status} - ${rawText.slice(0, 280)}`,
    };
  }

  let data: MetasoSearchResponse;
  try {
    data = JSON.parse(rawText) as MetasoSearchResponse;
  } catch {
    return {
      ok: false,
      scope,
      status: 502,
      retryable: true,
      error: `${METASO_SCOPE_INFO[scope].label}返回无法解析`,
    };
  }

  if (data.error || data.message) {
    const msg = String(data.error || data.message);
    const retryable = /internal error|timeout|busy|限流|过载/i.test(msg);
    return {
      ok: false,
      scope,
      status: 502,
      retryable,
      error: `${METASO_SCOPE_INFO[scope].label}: ${msg}`,
    };
  }

  const citations = mapMetasoResponseToCitations(data, scope);
  return {
    ok: true,
    scope,
    citations,
    content: formatMetasoScholarsContent(citations),
  };
}

async function fetchMetasoSearch(
  query: string,
  scope: MetasoScope,
  apiKey: string,
  signal?: AbortSignal
): Promise<
  | { ok: true; scope: MetasoScope; citations: Citation[]; content: string }
  | { ok: false; scope: MetasoScope; status: number; error: string }
> {
  let last = await fetchMetasoSearchOnce(query, scope, apiKey, signal);
  if (last.ok) return last;
  if (last.retryable) {
    await sleep(450 + Math.floor(Math.random() * 350), signal);
    last = await fetchMetasoSearchOnce(query, scope, apiKey, signal);
    if (last.ok) return last;
  }
  return { ok: false, scope: last.scope, status: last.status, error: last.error };
}

/** 限制对秘塔的并发，降低一波打爆触发 502 的概率 */
async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) || 0 }, async () => {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = { status: 'fulfilled', value: await worker(items[i]) };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
    }
  });
  await Promise.all(runners);
  return results;
}

function mergeCitations(pools: Citation[][]): Citation[] {
  const out: Citation[] = [];
  for (const list of pools) {
    for (const c of list) {
      if (!c.link) continue;
      if (out.some((e) => e.link === c.link && e.metasoScope === c.metasoScope)) continue;
      out.push(c);
    }
  }
  return out;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const query = typeof body.query === 'string' ? body.query : '';
    const multiQuery = body.multiQuery === true;
    const apiKey = body.apiKey || process.env.METASO_API_KEY || '';
    const scopes = normalizeMetasoScopes(body.scopes);

    if (!apiKey) {
      return Response.json({ error: '未配置秘塔API Key' }, { status: 400 });
    }
    if (!query.trim()) {
      return Response.json({ error: 'query 不能为空' }, { status: 400 });
    }

    // multiQuery 只扩学术向查询词；每个 query × 每个 scope 并发（限制总量）
    const queries = multiQuery ? buildMultiQueries(query) : [query.slice(0, 500)];
    const jobs: Array<{ q: string; scope: MetasoScope }> = [];
    for (const q of queries) {
      for (const scope of scopes) {
        jobs.push({ q, scope });
      }
    }
    // 防止爆炸：最多 3 queries × 4 scopes = 12；再裁到 6，且并发≤2（秘塔易 502）
    const capped = jobs.slice(0, 6);

    const results = await mapPool(capped, 2, (job) =>
      fetchMetasoSearch(job.q, job.scope, apiKey, req.signal)
    );

    const okPools: Citation[][] = [];
    const contents: string[] = [];
    const errors: string[] = [];
    const scopeHits: Partial<Record<MetasoScope, number>> = {};

    for (const result of results) {
      if (result.status !== 'fulfilled') {
        errors.push(result.reason instanceof Error ? result.reason.message : '网络错误');
        continue;
      }
      if (!result.value.ok) {
        errors.push(result.value.error);
        continue;
      }
      okPools.push(result.value.citations);
      scopeHits[result.value.scope] =
        (scopeHits[result.value.scope] || 0) + result.value.citations.length;
      if (result.value.content) contents.push(result.value.content);
    }

    if (okPools.length === 0) {
      return Response.json(
        { error: errors[0] || '秘塔检索失败', details: errors, scopes },
        { status: 502 }
      );
    }

    const citations = mergeCitations(okPools);
    return Response.json({
      content: contents.join('\n\n---\n\n'),
      citations,
      scopes,
      scopeHits,
      queryCount: queries.length,
      jobCount: capped.length,
      okCount: okPools.length,
    });
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      return Response.json({ error: 'aborted' }, { status: 499 });
    }
    const message = err instanceof Error ? err.message : 'Unknown error';
    return Response.json({ error: message }, { status: 500 });
  }
}
