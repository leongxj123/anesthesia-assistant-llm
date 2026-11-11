import { Citation, LiteratureSource } from './types';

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
              description: '用户原始问题，有助于理解检索意图',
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
        description: '抓取单个公开网页，返回 Markdown 正文。用于阅读指南或文献详情页。',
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
          '秘塔检索：按已开启范围并发查学术论文(scholar)、文库PDF(document)、图片(image)、视频(video)；返回带可核对摘录的条目。',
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

export const TOOL_AGENT_SYSTEM = `你是麻醉科循证检索 Agent。根据患者病情调用工具收集证据，再给出简短检索小结。

规则：
1. 必须通过 tool calls 检索，不要编造文献。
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
   - 最终小结必须单列「证据冲突」：各方说法各是什么、你更倾向采信哪一方及理由；若仍无法判定，明确写「证据不一致，建议以最新指南原文与科室规范为准」。
8. 工具结果返回且无需再查时，用中文输出：3-6 条「麻醉核心关注点」+ 检索小结（可含「证据冲突」段）；纯文本，不要再调工具。
9. 若某工具失败，改用其他工具或结束并说明。`;

export function parseToolArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export type ToolExecutor = {
  deepseekSearch: (query: string, oriQuestion?: string) => Promise<Citation[]>;
  deepseekFetch: (url: string) => Promise<{ title: string; content: string } | null>;
  metasoSearch: (query: string) => Promise<{ content: string; citations: Citation[] }>;
  pubmedSearch: (query: string) => Promise<Citation[]>;
};

export async function executeToolCall(
  call: ToolCall,
  executor: ToolExecutor
): Promise<{ content: string; citations: Citation[]; metasoContent: string; trace: ToolTraceItem }> {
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
        metasoContent: '',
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
      if (!page) {
        return {
          content: JSON.stringify({ error: 'fetch_failed' }),
          citations: [],
          metasoContent: '',
          trace: { name, args, ok: false, summary: `抓取失败 ${url}` },
        };
      }
      const truncated = page.content.slice(0, 6000);
      return {
        content: JSON.stringify({ title: page.title, content: truncated }),
        citations: page.title
          ? [{ title: page.title, link: url, source: 'deepseek', snippet: truncated.slice(0, 200) }]
          : [],
        metasoContent: '',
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
        }),
        citations: result.citations,
        metasoContent: result.content,
        trace: {
          name,
          args,
          ok: true,
          summary: `秘塔「${query}」→ ${result.citations.length} 条`,
        },
      };
    }

    if (name === 'pubmed_search') {
      const query = String(args.query || '');
      const citations = await executor.pubmedSearch(query);
      return {
        content: JSON.stringify({
          count: citations.length,
          results: citations.map((c) => ({
            title: c.title,
            url: c.link,
            journal: c.journal,
            pmid: c.pmid,
          })),
        }),
        citations,
        metasoContent: '',
        trace: {
          name,
          args,
          ok: true,
          summary: `PubMed「${query}」→ ${citations.length} 条`,
        },
      };
    }

    return {
      content: JSON.stringify({ error: `unknown_tool:${name}` }),
      citations: [],
      metasoContent: '',
      trace: { name, args, ok: false, summary: `未知工具 ${name}` },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'error';
    return {
      content: JSON.stringify({ error: msg }),
      citations: [],
      metasoContent: '',
      trace: { name, args, ok: false, summary: `${name} 异常: ${msg}` },
    };
  }
}
