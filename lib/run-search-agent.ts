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

    for (const call of toolCalls) {
      const result = await executeToolCall(call, executor);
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

  return { citations, metasoContent, agentSummary, toolTrace };
}
