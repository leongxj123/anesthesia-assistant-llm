import { formatMetasoScholarsContent, METASO_SCOPE_INFO, normalizeMetasoScopes } from '@/lib/metaso-search';
import { METASO_BUDGET_MS, searchMetasoScope, type MetasoScopeResult } from '@/lib/metaso-upstream';
import type { Citation, MetasoScope } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 30;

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

/** 不同范围可并行，按请求顺序汇总，避免偶发错误丢掉已取得的文献。 */
async function mapPool<T, R>(items: T[], concurrency: number, worker: (item: T) => Promise<R>) {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(items.length, concurrency) }, run));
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
    if (req.signal.aborted) return Response.json({ error: 'aborted' }, { status: 499 });
    const body = await req.json().catch(() => null);
    const query = typeof body?.query === 'string' ? body.query.trim() : '';
    const key = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
    const apiKey = (key || process.env.METASO_API_KEY?.trim() || '').replace(/^Bearer\s+/i, '');
    const scopes = normalizeMetasoScopes(body?.scopes);

    if (!apiKey) {
      return Response.json({ source: 'metaso', error: '未配置秘塔 API Key' }, { status: 400 });
    }
    if (/[^\x21-\x7e]/.test(apiKey)) {
      return Response.json({ source: 'metaso', error: '秘塔 API Key 格式有误' }, { status: 400 });
    }
    if (!query) {
      return Response.json({ source: 'metaso', error: '检索词不能为空' }, { status: 400 });
    }

    const queries = body.multiQuery === true ? buildMultiQueries(query) : [query.slice(0, 500)];
    const jobs = queries.flatMap((q) => scopes.map((scope) => ({ q, scope }))).slice(0, 6);
    const deadline = Date.now() + METASO_BUDGET_MS;
    const results: MetasoScopeResult[] = [];
    const cooling = new Map<MetasoScope, { until: number; failure: Extract<MetasoScopeResult, { ok: false }> }>();
    // 先完成同一关键词的各范围，随后才发下一个关键词，确保能观察前一轮的限流。
    for (let start = 0; start < jobs.length; start += scopes.length) {
      const batch = jobs.slice(start, start + scopes.length);
      results.push(...await mapPool(batch, 2, async ({ q, scope }) => {
        const pause = cooling.get(scope);
        if (pause && pause.until > Date.now()) return pause.failure;
        const result = await searchMetasoScope(q, scope, apiKey, req.signal, deadline);
        if (!result.ok && result.retryAfterMs && [429, 503].includes(result.status)) {
          cooling.set(scope, { until: Date.now() + result.retryAfterMs, failure: result });
        }
        return result;
      }));
    }
    if (req.signal.aborted) return Response.json({ error: 'aborted' }, { status: 499 });

    const okPools: Citation[][] = [];
    const scopeHits: Partial<Record<MetasoScope, number>> = {};
    results.forEach((result, i) => {
      if (!result.ok) return;
      const { scope } = jobs[i];
      okPools.push(result.citations);
      scopeHits[scope] = (scopeHits[scope] || 0) + result.citations.length;
    });

    const failures = results.flatMap((result, i) =>
      result.ok ? [] : [{ ...result, scope: jobs[i].scope }]
    );
    const errors = failures.map((f) => `${METASO_SCOPE_INFO[f.scope].label}失败，${f.error}`);
    // 等待时长按范围返回，避免学术被限流时停掉仍然可用的文库。
    const cooldowns = [...cooling].flatMap(([scope, { until, failure }]) => {
      const seconds = Math.ceil((until - Date.now()) / 1000);
      return seconds > 0 ? [{ scope, seconds, status: failure.status }] : [];
    });
    if (okPools.length === 0) {
      // 混合错误优先反馈用户可处理的鉴权、额度或频率问题。
      const primary = failures.find((f) => [401, 402, 403].includes(f.status))
        || failures.find((f) => f.status === 429) || failures[0];
      const headers = new Headers();
      const retryAfter = Math.max(0, ...cooldowns.map((item) => item.seconds));
      if (retryAfter) headers.set('Retry-After', String(retryAfter));
      return Response.json(
        { source: 'metaso', error: primary.error, details: [...new Set(errors)], scopes, cooldowns },
        { status: primary.status, headers }
      );
    }

    const citations = mergeCitations(okPools);
    return Response.json({
      content: formatMetasoScholarsContent(citations),
      citations,
      scopes,
      scopeHits,
      queryCount: queries.length,
      jobCount: jobs.length,
      okCount: okPools.length,
      warnings: [...new Set(errors)],
      cooldowns,
    });
  } catch (err: unknown) {
    if (req.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return Response.json({ error: 'aborted' }, { status: 499 });
    }
    return Response.json({ source: 'metaso', error: '处理秘塔检索结果时出错' }, { status: 500 });
  }
}
