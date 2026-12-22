import type { Citation, LiteratureSource, MetasoScope } from './types';
import { formatMetasoScholarsContent, METASO_SCOPE_INFO } from './metaso-search';
import { SearchRequestError, withSearchTimeout } from './search-request';

export interface ToolDef {
  type: 'function';
  function: {
    name: string;
    description: string;
    strict?: boolean;
    parameters: Record<string, unknown>;
  };
}

export interface ToolCall {
  id: string;
  type?: string;
  function: { name: string; arguments: string };
}

export interface AssistantToolMessage {
  role: 'assistant';
  content: string | null;
  tool_calls?: ToolCall[];
}

export type ToolTraceItem = {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  partial?: boolean;
  cached?: boolean;
  summary: string;
};

/** 按已开启的检索源组装 DeepSeek Tool Calls 定义 */
export function buildSearchTools(sources: LiteratureSource[]): ToolDef[] {
  const tools: ToolDef[] = [];

  if (sources.includes('deepseek')) {
    tools.push({
      type: 'function',
      function: {
        name: 'deepseek_web_search',
        description:
          '使用 DeepSeek 官方联网搜索引擎检索网页（指南、共识、新闻、医院资料等）。适合中文临床问题与时效信息。',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: '搜索词，1-128 字。可用 site: / after: 等语法',
            },
            ori_question: {
              type: 'string',
              description: '简明概括检索意图，只填写主题词，不含个人身份信息或原始病历',
            },
          },
          required: ['query'],
          additionalProperties: false,
        },
      },
    });
    tools.push({
      type: 'function',
      function: {
        name: 'deepseek_web_fetch',
        description: '阅读指南或文献详情。仅使用本轮搜索结果中的完整公开链接，原样复制 URL，禁止猜测或拼接。提取失败后改查其他来源。',
        parameters: {
          type: 'object',
          properties: {
            url: { type: 'string', description: '完整 http(s) URL' },
          },
          required: ['url'],
          additionalProperties: false,
        },
      },
    });
  }

  if (sources.includes('metaso')) {
    tools.push({
      type: 'function',
      function: {
        name: 'metaso_scholar_search',
        description:
          '秘塔检索：按已开启范围查学术论文(scholar)、文库PDF(document)、图片(image)、视频(video)；返回带可核对摘录的条目。',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: '中文检索词组合' },
          },
          required: ['query'],
          additionalProperties: false,
        },
      },
    });
  }

  if (sources.includes('pubmed')) {
    tools.push({
      type: 'function',
      function: {
        name: 'pubmed_search',
        description: 'PubMed 英文生物医学文献检索，使用 MeSH/布尔式更佳。',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'English PubMed query' },
          },
          required: ['query'],
          additionalProperties: false,
        },
      },
    });
  }

  return tools;
}

export const TOOL_AGENT_SYSTEM = `你是麻醉科循证检索 Agent。仅使用本轮提供的工具收集证据，不代写最终回答。

规则：
1. 必须通过 tool calls 检索，不要编造文献。传给任何检索工具的参数仅保留公开医学主题和关键词，严禁包含姓名、证件号、病案号、联系方式或病例原文。
2. 检索主题必须紧扣用户问题中的疾病/手术/检查/用药；用户未提及抗凝抗血小板时不要去搜抗栓专题。
3. 优先覆盖：手术时机、合并症围术期管理、相关指南；仅当病例明确涉及抗凝/抗血小板时才检索该专题。
4. **禁止跑偏**：不要检索「病历书写规范 / 文书格式 / 日间手术病历书写」等行政文书类内容，除非用户明确要求。不要检索与本病例无关的血管外科/整形/疼痛介入专题。
5. **上下文**：若用户消息很短、未给出新病例细节，但对话前文已有完整病情，按前文病例检索；不要回复「缺少病例信息」后去搜文书规范。若确实没有任何病例信息，再说明无法检索。
6. 每个数据源通常先调用 1-2 次；若发现冲突可追加检索，总轮次内尽量查清。优先权威来源（学会指南 PDF、PubMed、国内共识），避免博客样例页、Cloudflare 挑战页、过短/乱码标题。
7. **证据冲突处理（重要）**：
   - 若 DeepSeek 联网 / 秘塔 / PubMed 对同一关键点（停药窗口、手术等待时间、剂量、禁忌等）结论不一致，必须再检索核实，不要直接忽略。
   - 复核方式：用更精确的查询词再次 search；对疑似指南/共识原文页使用 deepseek_web_fetch 阅读关键段落。
   - 可信度大致排序（同主题比较时）：近年版本学会指南/专家共识 > 系统评价/Meta/RCT > 叙述性综述 > 医院科普/新闻网页；中文临床问题应同时重视国内共识。
   - 多源返回内容相关度接近时，系统默认优先采信顺序为：秘塔学术 > PubMed > DeepSeek 联网（用户可在界面调整权重）。
8. 工具结果已足够或无法继续时，只回复「检索结束」，不要再调工具。
9. 网页抓取只使用已检索到的原始完整链接，不改域名、路径或参数。不要重复抓取无法读取的同一页面。若某工具失败，仅可改用已启用的其他工具或结束。`;

export function parseToolArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** 明确允许展示的提示。不要将上游正文或异常堆栈放进模型上下文。 */
export class SearchToolError extends Error {}

type SearchResult = { citations: Citation[]; warnings?: string[] };
type MetasoResult = SearchResult & { content: string; cached?: boolean };

export type ToolExecutor = {
  deepseekSearch: (query: string, oriQuestion?: string) => Promise<Citation[]>;
  deepseekFetch: (url: string) => Promise<{ title: string; content: string; doi?: string } | null>;
  metasoSearch: (query: string) => Promise<MetasoResult>;
  pubmedSearch: (query: string) => Promise<Citation[] | SearchResult>;
};

/** 按一次发送共享已成功的请求和正在进行的同词请求。失败与不完整结果允许重新获取。 */
function reuseSearch<A extends unknown[], T>(
  fn: (...args: A) => Promise<T>, usable: (result: T) => boolean, signal?: AbortSignal
): (...args: A) => Promise<T> {
  const cache = new Map<string, Promise<T>>();
  return (...args) => {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const key = JSON.stringify(args);
    const existing = cache.get(key);
    if (existing) return existing;
    const request = fn(...args).then((value) => {
      if (!usable(value)) cache.delete(key);
      return value;
    }, (err) => {
      cache.delete(key);
      throw err;
    });
    cache.set(key, request);
    return request;
  };
}

export function createSearchExecutor(executor: ToolExecutor, signal?: AbortSignal): ToolExecutor {
  return {
    deepseekSearch: reuseSearch(executor.deepseekSearch, Array.isArray, signal),
    deepseekFetch: reuseSearch(executor.deepseekFetch, (page) => Boolean(page?.content?.trim()), signal),
    pubmedSearch: reuseSearch(executor.pubmedSearch, (result) =>
      Array.isArray(result) || !result.warnings?.length, signal
    ),
    metasoSearch: executor.metasoSearch, // 秘塔由 createMetasoSearch 按范围复用。
  };
}

/** 每次发送创建一次，初检和补检共用，避免重复提示同一个问题。 */
export function createMetasoSearch(options: {
  scopes: MetasoScope[];
  apiKey?: string;
  signal: AbortSignal;
  onNotice: (message: string) => void;
}): ToolExecutor['metasoSearch'] {
  const { scopes, signal, onNotice } = options;
  const apiKey = options.apiKey?.trim() || undefined;
  const seen = new Set<string>();
  const cooling = new Map<MetasoScope, { until: number; status: number }>();
  // 严格限于这一条消息，跨初检、补检复用成功范围。空数组也是有效结果。
  const cache = new Map<string, Map<MetasoScope, Citation[]>>();
  const notify = (message: string) => {
    if (seen.has(message) || signal.aborted) return;
    seen.add(message);
    onNotice(message);
  };
  const fail = (reason: string): never => {
    const message = `秘塔检索失败，${reason}`;
    notify(message);
    throw new SearchToolError(message);
  };

  return async (rawQuery) => {
    signal.throwIfAborted();
    const query = rawQuery.trim().slice(0, 500);
    if (!query) return fail('检索词不能为空');
    const hits = cache.get(query) ?? new Map<MetasoScope, Citation[]>();
    const warnings: string[] = [];
    const pending = scopes.filter((scope) => {
      if (hits.has(scope)) return false;
      const pause = cooling.get(scope);
      if (!pause || pause.until <= Date.now()) return true;
      warnings.push(`${METASO_SCOPE_INFO[scope].label}暂缓，等待上游恢复（HTTP ${pause.status}）`);
      return false;
    });

    // 缓存与本次结果混合时按配置顺序恢复引用和对应摘录。
    const merged = (warning?: string): MetasoResult => {
      if (warning) warnings.push(warning);
      if (!hits.size) return fail(warnings.join('；'));
      const citations = scopes.flatMap((scope) => hits.get(scope) ?? []);
      if (warnings.length) notify(`秘塔仅完成部分检索。${warnings.join('；')}`);
      return { content: formatMetasoScholarsContent(citations), citations, warnings, cached: !pending.length };
    };
    if (!pending.length) return merged();

    let response: Response | undefined;
    let data: {
      source?: string;
      error?: string;
      content?: string;
      citations?: Citation[];
      warnings?: string[];
      scopeHits?: Partial<Record<MetasoScope, number>>;
      cooldowns?: Array<{ scope: MetasoScope; seconds: number; status: number }>;
    } | null;
    try {
      const result = await withSearchTimeout(signal, 23_000, async (bounded) => {
        const res = await fetch('/api/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, multiQuery: false, scopes: pending, apiKey }),
          signal: bounded,
        });
        response = res;
        return { res, data: await res.json() };
      });
      response = result.res;
      data = result.data;
    } catch (err) {
      signal.throwIfAborted();
      if (err instanceof Error && err.name === 'AbortError') throw err;
      if (err instanceof SearchRequestError && err.status === 504) return merged('等待检索结果超时');
      return merged(response ? `HTTP ${response.status}，响应格式异常` : '无法连接检索服务，请稍后重试');
    }
    signal.throwIfAborted();

    // HTTP 200 也可能只有部分范围可用。优先采用各范围的等待时长。
    const pauses = Array.isArray(data?.cooldowns) ? data.cooldowns : [];
    for (const item of pauses) {
      if (!pending.includes(item?.scope) || !Number.isFinite(item.seconds) || item.seconds <= 0) continue;
      if (item.status !== 429 && item.status !== 503) continue;
      cooling.set(item.scope, { status: item.status, until: Date.now() + item.seconds * 1000 });
    }
    if (!response.ok) {
      const detail = data?.source === 'metaso' && typeof data.error === 'string'
        ? data.error.trim().slice(0, 120) : '';
      const code = `HTTP ${response.status}`;
      const reason = !detail ? code : detail.includes(code) ? detail : `${code}，${detail}`;
      // 兼容没有分范围信息的旧接口或网关。
      const seconds = Number(response.headers.get('Retry-After'));
      if (!pauses.length && [429, 503].includes(response.status) && seconds > 0 && Number.isFinite(seconds)) {
        for (const scope of pending) {
          cooling.set(scope, { status: response.status, until: Date.now() + seconds * 1000 });
        }
      }
      return merged(reason);
    }
    if (!Array.isArray(data?.citations) || typeof data.content !== 'string') return merged('响应格式异常');

    const upstreamWarnings = Array.isArray(data.warnings)
      ? data.warnings.filter((w) => typeof w === 'string' && w.trim())
      : [];
    const citations = data.citations.map((c) => ({ ...c, source: 'metaso' as const }));
    const hadCache = hits.size > 0;
    for (const scope of pending) {
      if (typeof data.scopeHits?.[scope] === 'number' || !upstreamWarnings.length) {
        hits.set(scope, citations.filter((c) => c.metasoScope === scope || (!c.metasoScope && pending.length === 1)));
      }
    }
    if (hits.size) cache.set(query, hits);
    warnings.push(...upstreamWarnings);
    if (hadCache) return merged();
    if (warnings.length) notify(`秘塔仅完成部分检索。${warnings.join('；')}`);
    return { content: data.content, citations, warnings };
  };
}

export async function executeToolCall(
  call: ToolCall,
  executor: ToolExecutor
): Promise<{ content: string; citations: Citation[]; trace: ToolTraceItem }> {
  const args = parseToolArgs(call.function.arguments);
  const name = call.function.name;

  try {
    if (name === 'deepseek_web_search') {
      const query = String(args.query || '').slice(0, 128);
      const ori = String(args.ori_question || '').slice(0, 128);
      const citations = await executor.deepseekSearch(query, ori || undefined);
      return {
        content: JSON.stringify({
          count: citations.length,
          results: citations.map((c) => ({
            title: c.title,
            url: c.link,
            snippet: c.snippet?.slice(0, 300),
            site: c.journal,
          })),
        }),
        citations,
        trace: {
          name,
          args,
          ok: true,
          summary: `联网搜索「${query}」→ ${citations.length} 条`,
        },
      };
    }

    if (name === 'deepseek_web_fetch') {
      const url = String(args.url || '');
      const page = await executor.deepseekFetch(url);
      if (!page?.content?.trim()) {
        return {
          content: JSON.stringify({ error: 'fetch_failed' }),
          citations: [],
          trace: { name, args, ok: false, summary: '网页抓取失败，未取得正文' },
        };
      }
      const truncated = page.content.slice(0, 6000);
      return {
        content: JSON.stringify({ title: page.title, content: truncated }),
        citations: page.title
          ? [{ title: page.title, link: url, source: 'deepseek', snippet: truncated, pageExcerpt: true, doi: page.doi }]
          : [],
        trace: { name, args, ok: true, summary: `抓取 ${page.title || url}` },
      };
    }

    if (name === 'metaso_scholar_search') {
      const query = String(args.query || '');
      const result = await executor.metasoSearch(query);
      return {
        content: JSON.stringify({
          content: result.content.slice(0, 4000),
          citations: result.citations.map((c) => ({ title: c.title, url: c.link })),
          warnings: result.warnings?.length ? result.warnings : undefined,
        }),
        citations: result.citations,
        trace: {
          name,
          args,
          ok: true,
          partial: Boolean(result.warnings?.length),
          cached: result.cached,
          summary: result.warnings?.length
            ? `秘塔部分失败，保留 ${result.citations.length} 条（${result.warnings.join('；')}）`
            : `秘塔${result.cached ? '复用' : ''}「${query}」→ ${result.citations.length} 条`,
        },
      };
    }

    if (name === 'pubmed_search') {
      const query = String(args.query || '');
      const result = await executor.pubmedSearch(query);
      const { citations, warnings } = Array.isArray(result) ? { citations: result, warnings: undefined } : result;
      return {
        content: JSON.stringify({
          count: citations.length,
          results: citations.map((c) => ({
            title: c.title,
            url: c.link,
            journal: c.journal,
            pmid: c.pmid,
            doi: c.doi,
            year: c.date?.match(/(?:19|20)\d{2}/)?.[0],
            publicationTypes: c.publicationTypes,
            abstract: (c.abstract || c.snippet)?.slice(0, 600),
          })),
          warnings: warnings?.length ? warnings : undefined,
        }),
        citations,
        trace: {
          name,
          args,
          ok: true,
          partial: Boolean(warnings?.length),
          summary: warnings?.length
            ? `PubMed 部分完成，保留 ${citations.length} 条（${warnings.join('；')}）`
            : `PubMed「${query}」→ ${citations.length} 条`,
        },
      };
    }

    return {
      content: JSON.stringify({ error: `unknown_tool:${name}` }),
      citations: [],
      trace: { name, args, ok: false, summary: `未知工具 ${name}` },
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    const labels: Record<string, string> = {
      deepseek_web_search: 'DeepSeek 联网搜索',
      deepseek_web_fetch: 'DeepSeek 网页抓取',
      pubmed_search: 'PubMed 检索',
      metaso_scholar_search: '秘塔检索',
    };
    const msg = err instanceof SearchToolError ? err.message : `${labels[name] || '工具调用'}失败`;
    return {
      content: JSON.stringify({ error: msg }),
      citations: [],
      trace: { name, args, ok: false, summary: msg },
    };
  }
}
