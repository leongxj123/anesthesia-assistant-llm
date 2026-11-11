import {
  AssistantToolMessage,
  TOOL_AGENT_SYSTEM,
  ToolTraceItem,
  buildSearchTools,
  executeToolCall,
  type ToolExecutor,
} from './agent-tools';
import { isJunkCitation, normalizeCitationUrl } from './citation-quality';
import { Citation, LiteratureSource } from './types';

export type SearchAgentResult = {
  citations: Citation[];
  metasoContent: string;
  agentSummary: string;
  toolTrace: ToolTraceItem[];
};

type ProviderCreds = {
  apiUrl?: string;
  apiKey?: string;
  model?: string;
};

/**
 * DeepSeek Tool Calls 检索 Agent：规划 → 调工具 → 再规划，最多 maxRounds 轮
 */
export async function runSearchAgent(options: {
  userInput: string;
  /** 多轮追问时注入上文病例摘要，避免 Agent 只看到短句而跑偏 */
  conversationContext?: string;
  sources: LiteratureSource[];
  provider?: ProviderCreds;
  executor: ToolExecutor;
  maxRounds?: number;
  onTrace?: (item: ToolTraceItem) => void;
  signal?: AbortSignal;
}): Promise<SearchAgentResult> {
  const { userInput, conversationContext, sources, provider, executor, onTrace, signal } = options;
  // 略增轮次：允许发现冲突后追加 search/fetch 复核
  const maxRounds = options.maxRounds ?? 5;
  const tools = buildSearchTools(sources);

  if (tools.length === 0) {
    return { citations: [], metasoContent: '', agentSummary: '', toolTrace: [] };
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

  const citations: Citation[] = [];
  let metasoContent = '';
  const toolTrace: ToolTraceItem[] = [];
  let agentSummary = '';

  const pushCitation = (list: Citation[]) => {
    for (const c of list) {
      if (!c.link || isJunkCitation(c)) continue;
      const key = normalizeCitationUrl(c.link);
      if (!key) continue;
      if (citations.some((e) => normalizeCitationUrl(e.link) === key)) continue;
      citations.push(c);
    }
  };

  for (let round = 0; round < maxRounds; round++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const body: Record<string, unknown> = {
      messages,
      tools,
      temperature: 0.2,
    };
    if (provider?.apiUrl) body.apiUrl = provider.apiUrl;
    if (provider?.apiKey) body.apiKey = provider.apiKey;
    // tool calling 用 chat 更稳；reasoner/flash 也改走 chat
    if (provider?.model) {
      const m = provider.model.toLowerCase();
      body.model = m.includes('reasoner') || m.includes('flash') ? 'deepseek-chat' : provider.model;
    }

    const res = await fetch('/api/tool-round', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || `Tool round HTTP ${res.status}`);
    }

    const data = await res.json();
    const message = data.message as AssistantToolMessage | null;
    if (!message) break;

    const toolCalls = message.tool_calls || [];
    if (toolCalls.length === 0) {
      agentSummary = String(message.content || '').trim();
      break;
    }

    // 追加 assistant tool_calls 消息（官方多轮要求）
    messages.push({
      role: 'assistant',
      content: message.content,
      tool_calls: toolCalls,
    });

    // 同轮多工具并发请求，按原始 tool_calls 顺序回写，缩短总等待
    const results = await Promise.all(toolCalls.map((call) => executeToolCall(call, executor)));
    for (let i = 0; i < toolCalls.length; i++) {
      const call = toolCalls[i];
      const result = results[i];
      toolTrace.push(result.trace);
      onTrace?.(result.trace);
      pushCitation(result.citations);
      if (result.metasoContent) {
        metasoContent += (metasoContent ? '\n\n---\n\n' : '') + result.metasoContent;
      }
      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: result.content,
      });
    }
  }

  // 打满轮次仍无文字小结时，强制无工具收束一轮，避免空 summary
  if (!agentSummary.trim() && (citations.length > 0 || toolTrace.length > 0 || metasoContent)) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const wrapMessages = [
      ...messages,
      {
        role: 'user',
        content:
          '请根据已收集的工具结果，用中文输出：3–6 条「麻醉核心关注点」+ 检索小结（若有证据冲突须单列）。不要再调用任何工具。',
      },
    ];
    const wrapBody: Record<string, unknown> = {
      messages: wrapMessages,
      temperature: 0.2,
    };
    if (provider?.apiUrl) wrapBody.apiUrl = provider.apiUrl;
    if (provider?.apiKey) wrapBody.apiKey = provider.apiKey;
    if (provider?.model) {
      const m = provider.model.toLowerCase();
      wrapBody.model = m.includes('reasoner') || m.includes('flash') ? 'deepseek-chat' : provider.model;
    }

    try {
      const wrapRes = await fetch('/api/tool-round', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(wrapBody),
        signal,
      });
      if (wrapRes.ok) {
        const wrapData = await wrapRes.json();
        const wrapMsg = wrapData.message as AssistantToolMessage | null;
        const text = String(wrapMsg?.content || '').trim();
        if (text) agentSummary = text;
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      // 收束失败不阻断主流程
    }

    if (!agentSummary.trim()) {
      agentSummary = `已完成 ${toolTrace.length} 次工具调用，汇总 ${citations.length} 条候选文献；请结合过滤后的引用生成意见。`;
    }
  }

  return { citations, metasoContent, agentSummary, toolTrace };
}
