import {
  AssistantToolMessage,
  TOOL_AGENT_SYSTEM,
  SearchToolError,
  ToolTraceItem,
  buildSearchTools,
  executeToolCall,
  type ToolCall,
  type ToolExecutor,
} from './agent-tools';
import { dedupeCitationsByUrl, isJunkCitation } from './citation-quality';
import { topicSearchCalls } from './planning-fallback';
import { explicitlyDeclinesSearch } from './query-intent';
import { fetchSearchJson, SearchRequestError } from './search-request';
import { Citation, LiteratureSource } from './types';

export type SearchAgentResult = {
  citations: Citation[];
  toolTrace: ToolTraceItem[];
  interruption?: string;
  fallback?: boolean;
  fallbackReason?: string;
};

type ProviderCreds = {
  apiUrl?: string;
  apiKey?: string;
  model?: string;
};

/** 同轮秘塔查询串行，同词共享请求。每个请求内部还会并发检索多个范围。 */
function roundExecutor(executor: ToolExecutor, signal?: AbortSignal): ToolExecutor {
  const requests = new Map<string, ReturnType<ToolExecutor['metasoSearch']>>();
  let tail: Promise<unknown> = Promise.resolve();
  return {
    ...executor,
    metasoSearch(query) {
      const existing = requests.get(query);
      if (existing) return existing;
      const run = () => {
        signal?.throwIfAborted();
        return executor.metasoSearch(query);
      };
      // 前一个查询失败时仍可继续，用户取消时不再发起排队中的请求。
      const request = tail.then(run, run);
      requests.set(query, request);
      tail = request;
      return request;
    },
  };
}

interface AgentOptions {
  userInput: string;
  /** 多轮追问时注入上文病例摘要，避免 Agent 只看到短句而跑偏 */
  conversationContext?: string;
  sources: LiteratureSource[];
  provider?: ProviderCreds;
  executor: ToolExecutor;
  maxRounds?: number;
  onTrace?: (item: ToolTraceItem) => void;
  onSearch?: (round: number, sources: string[], fallback?: boolean) => void;
  onReconnect?: () => void;
  signal?: AbortSignal;
}

/** 仅在首轮浏览器尚未收到响应就断开时重连，不能在部署端重试后再叠加一轮。 */
async function reconnect(signal?: AbortSignal) {
  signal?.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel);
      resolve();
    }, 600);
    signal?.addEventListener('abort', cancel, { once: true });
  });
  signal?.throwIfAborted();
}

const channel: Record<string, string> = {
  metaso_scholar_search: '秘塔', pubmed_search: 'PubMed',
  deepseek_web_search: 'DeepSeek', deepseek_web_fetch: '网页正文',
};

/** 两种检索共用来源限制、实际工具调用、去重前过滤和进度回调。 */
async function executeRound(options: AgentOptions, calls: ToolCall[], allowed: Set<string>, round: number, fallback = false) {
  const { signal, executor, onTrace } = options;
  signal?.throwIfAborted();
  const current = roundExecutor(executor, signal);
  options.onSearch?.(round, [...new Set(calls.flatMap(({ function: fn }) =>
    allowed.has(fn.name) && channel[fn.name] ? [channel[fn.name]] : []))], fallback);
  signal?.throwIfAborted();
  const results = await Promise.all(calls.map((call) => {
    if (allowed.has(call.function.name)) return executeToolCall(call, current);
    return {
      content: JSON.stringify({ error: '该工具未启用，请仅使用本轮提供的检索工具' }),
      citations: [],
      trace: { name: call.function.name, args: {}, ok: false, summary: '已跳过未启用的检索工具' },
    };
  }));
  signal?.throwIfAborted();
  const toolTrace = results.map(result => result.trace);
  for (const item of toolTrace) {
    signal?.throwIfAborted();
    onTrace?.(item);
  }
  signal?.throwIfAborted();
  const citations = results.flatMap(result => result.citations.filter(item => item.link && !isJunkCitation(item)));
  return { results, citations, toolTrace };
}

/** 规划服务临时不可用时，按本轮选定的来源各执行一次固定医学主题检索。 */
export async function runTopicSearch(options: AgentOptions, fallbackReason?: string): Promise<SearchAgentResult> {
  const { signal, sources, userInput, conversationContext } = options;
  signal?.throwIfAborted();
  const allowed = new Set(buildSearchTools(sources).map(tool => tool.function.name));
  if (!allowed.size || explicitlyDeclinesSearch(userInput)) return { citations: [], toolTrace: [] };
  const calls = topicSearchCalls(userInput, conversationContext || '', sources);
  if (!calls.length) throw new SearchToolError((fallbackReason || '检索规划暂时不可用') + '，未能识别医学主题。请在问题中写明疾病、手术或药物名称后重试');
  const result = await executeRound(options, calls, allowed, 1, true);
  signal?.throwIfAborted();
  const citations = dedupeCitationsByUrl(result.citations);
  const interruption = citations.length ? undefined : result.toolTrace.some(item => item.ok)
    ? '已改用医学主题检索，未找到可用文献。'
    : '已改用医学主题检索，所选来源均未能完成。请检查连接或稍后补查。';
  return { citations, toolTrace: result.toolTrace, fallback: true, fallbackReason, interruption };
}

/** DeepSeek Tool Calls 检索 Agent：规划 → 调工具 → 再规划，最多 maxRounds 轮。 */
export async function runSearchAgent(options: AgentOptions): Promise<SearchAgentResult> {
  const { userInput, conversationContext, sources, provider, signal } = options;
  // 略增轮次：允许发现冲突后追加 search/fetch 复核
  const maxRounds = options.maxRounds ?? 5;
  const tools = buildSearchTools(sources);

  if (tools.length === 0 || explicitlyDeclinesSearch(userInput)) {
    return { citations: [], toolTrace: [] };
  }

  const userPrompt = conversationContext?.trim()
    ? [
        '以下为对话中的病例与上文摘要（检索必须紧扣这些病情，禁止检索文书规范/无关外科专题）：',
        conversationContext.trim().slice(0, 3500),
        '',
        '本轮用户问题：',
        userInput.slice(0, 2000),
        '',
        '请按需调用工具检索证据。',
      ].join('\n')
    : `请为以下麻醉相关问题检索证据（按需调用工具）：\n${userInput.slice(0, 2000)}`;

  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: TOOL_AGENT_SYSTEM },
    { role: 'user', content: userPrompt },
  ];

  const candidates: Citation[] = [];
  const allowed = new Set(tools.map(({ function: tool }) => tool.name));
  const toolTrace: ToolTraceItem[] = [];

  let interruption: string | undefined;
  const model = provider?.model;
  const requestRound = async (): Promise<AssistantToolMessage> => {
    const body = {
      messages,
      tools,
      temperature: 0.2,
      apiUrl: provider?.apiUrl,
      apiKey: provider?.apiKey,
      model: model && /reasoner|flash/i.test(model) ? 'deepseek-chat' : model,
    };
    const data = await fetchSearchJson<{ message?: AssistantToolMessage }>('/api/tool-round', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    }, 35_000);
    const message = data?.message;
    if (!message ||
        (message.tool_calls != null && !Array.isArray(message.tool_calls)) ||
        message.tool_calls?.some((call) => !call?.id || typeof call.function?.name !== 'string') ||
        (!message.tool_calls?.length && (typeof message.content !== 'string' || !message.content.trim()))) {
      throw new SearchToolError('未收到有效的检索计划或结束标记');
    }
    return message;
  };

  const describeInterruption = (err: unknown) => {
    signal?.throwIfAborted();
    if (err instanceof Error && err.name === 'AbortError') throw err;
    const cause = err instanceof SearchRequestError
      ? (err.receivedHttp ? `HTTP ${err.status}，${err.message}` : err.message)
      : err instanceof SearchToolError ? err.message : '请求失败或响应格式异常';
    return `检索规划中断（${cause}）${candidates.length ? '，已保留前面取得的候选文献' : ''}`;
  };

  for (let round = 0; round < maxRounds; round++) {
    signal?.throwIfAborted();
    let message: AssistantToolMessage;
    try {
      try {
        message = await requestRound();
      } catch (err) {
        signal?.throwIfAborted();
        if (round > 0 || !(err instanceof SearchRequestError) || err.receivedHttp || err.reason !== 'connection') throw err;
        options.onReconnect?.();
        await reconnect(signal);
        message = await requestRound();
      }
    } catch (err) {
      interruption = describeInterruption(err);
      // fetchSearchJson 只从本地原因码表和 HTTP 数字构造摘要，不转存响应正文。
      if (round === 0 && err instanceof SearchRequestError &&
          (err.status === 408 || err.status === 429 || err.status >= 500)) return runTopicSearch(options, interruption);
      if (!toolTrace.length) throw new SearchToolError(interruption);
      break;
    }
    signal?.throwIfAborted();
    const toolCalls = message.tool_calls || [];
    if (toolCalls.length === 0) break;

    // 追加 assistant tool_calls 消息（官方多轮要求）
    messages.push({
      role: 'assistant',
      content: message.content,
      tool_calls: toolCalls,
    });

    // 各来源仍可并行，按原始 tool_calls 顺序逐一回写，包括合并的重复查询。
    const batch = await executeRound(options, toolCalls, allowed, round + 1);
    toolTrace.push(...batch.toolTrace);
    candidates.push(...batch.citations);
    for (let i = 0; i < toolCalls.length; i++) {
      const call = toolCalls[i];
      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: batch.results[i].content,
      });
    }
  }

  signal?.throwIfAborted();
  return { citations: dedupeCitationsByUrl(candidates), toolTrace, interruption };
}
