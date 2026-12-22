import type { WorkflowStepId, WorkflowStepStatus } from '../components/AgentWorkflowBar';
import type { AppSettings, ChatMessage, ChatMode, LiteratureConfig } from './types';
import { getActiveProvider, getDeepSeekToolKey } from './settings';
import { buildFreeChatSystemPrompt, isVisionModel, VISION_MODEL } from './constants';
import { buildConsultationSystemPrompt } from './skill-content';
import { normalizeMetasoScopes } from './metaso-search';
import { buildApiMessages } from './build-api-messages';
import { buildAgentConversationContext, buildLiteratureFilterQuery, buildSkipLitFollowUpNote,
  shouldSkipLiteratureSearch, explicitlyDeclinesSearch, planningInput } from './query-intent';
import { createTurnSearch } from './search-client';
import { sourceReport } from './source-report';
import { runSearchAgent } from './run-search-agent';
import { SearchToolError } from './agent-tools';
import { filterRelevantCitations } from './relevance-filter';
import { dedupeCitationsByUrl, enrichCitationSnippets } from './citation-quality';
import { auditEvidence, evidenceReviewer } from './evidence-audit';
import { preferOriginals, readEvidenceDocuments, writingEvidence, type EvidenceDocuments } from './evidence-documents';
import { buildEvidencePrompt, completeDraft, splitEvidence } from './message-state';
import { parseSSEStream } from './stream-parser';
import { reviewDraft } from './review-draft';
import { withSearchTimeout, SearchRequestError } from './search-request';

interface ReplyOptions {
  settings: AppSettings;
  config: LiteratureConfig;
  mode: ChatMode;
  patientInfo: string;
  clinicalContext: string;
  history: ChatMessage[];
  user: ChatMessage;
  assistant: ChatMessage;
  continuing: boolean;
  signal: AbortSignal;
  onStart: (search: boolean, check: boolean, scan: boolean, reuseLiterature?: boolean) => void;
  onStep: (id: WorkflowStepId, status: WorkflowStepStatus, detail?: string) => void;
  onMessage: (message: ChatMessage) => void;
}

function generationProblem(err: unknown) {
  if (!(err instanceof SearchRequestError)) return '网络连接中断，请稍后重试。';
  const reasons: Record<number, string> = {
    400: '请检查模型、API Key 配置和输入长度',
    401: '请检查模型 API Key',
    403: '请检查模型访问权限',
    429: '请求过于频繁，请稍后重试',
    504: '等待回复超时，请稍后重试',
  };
  return `生成请求失败（HTTP ${err.status}），${reasons[err.status] || '请稍后重试'}。`;
}

/** 每轮独享状态和取消信号。正文锁定后，复核失败只改变复核提示。 */
export async function runReply(options: ReplyOptions): Promise<void> {
  const { settings, config, patientInfo, clinicalContext, history, user, continuing,
    signal, onStart, onStep, onMessage } = options;
  signal.throwIfAborted();
  const provider = getActiveProvider(settings);
  const credentials = { apiKey: provider?.apiKey, apiUrl: provider?.apiUrl };
  const prior = history.filter((message) => !message.generation).map((message) => {
    if (message.role !== 'assistant') return message;
    // 上轮编号属于上轮文献池，内部划线符也不能传给模型续用。
    const content = message.content.replace(/[⟪⟫]/g, '')
      .replace(/\[参考文献\s*[^\]]+\]/g, '（上轮引用，本轮需重新核对）');
    return { ...message, content };
  });
  const followUp = prior.some((m) => m.role === 'assistant' && m.content.trim());
  const skip = shouldSkipLiteratureSearch(user.content, followUp);
  const online = config.enabled && config.sources.length > 0 && !skip;
  const retrieve = online && !continuing;
  const check = settings.replyFactCheckEnabled !== false;
  const scan = online && check;
  onStart(retrieve, check, scan, !!(continuing && scan && options.assistant.citations?.length));

  let current = options.assistant;
  const warnings = new Set(current.retrievalWarnings);
  function publish(message: ChatMessage) {
    signal.throwIfAborted();
    current = warnings.size ? { ...message, retrievalWarnings: [...warnings] } : message;
    onMessage(current);
  }
  function notice(message: string) {
    if (!message || signal.aborted || warnings.has(message)) return;
    warnings.add(message);
    publish(current);
  }

  const executor = createTurnSearch({
    apiKey: getDeepSeekToolKey(provider), metasoKey: settings.metasoApiKey, signal, notice,
    scopes: normalizeMetasoScopes(config.metasoScopes?.length ? config.metasoScopes : settings.metasoScopes),
  });
  const context = [clinicalContext.trim().slice(0, 900), buildAgentConversationContext(prior, 2550)]
    .filter(Boolean).join('\n\n');
  const query = buildLiteratureFilterQuery(prior, [planningInput(user.content), clinicalContext].join('\n'));
  async function search(input: string, terms?: string[]) {
    const initial = !terms;
    let partial = false;
    if (initial) onStep('planning', 'active');
    const result = await runSearchAgent({
      userInput: planningInput(input), conversationContext: context, sources: config.sources,
      provider, executor, maxRounds: initial ? 5 : 3, signal,
      onReconnect() {
        if (!signal.aborted) onStep(initial ? 'planning' : 'gapsearch', 'active', '连接中断，正在重新连接');
      },
      onSearch(round, channels, fallback) {
        if (signal.aborted) return;
        if (fallback && initial) onStep('planning', 'done', '已切换到医学主题检索');
        const detail = [fallback ? '按医学主题检索' : `第 ${round} 轮`, channels.join('、')].filter(Boolean).join(' · ');
        onStep(initial ? 'searching' : 'gapsearch', 'active', detail);
      },
      onTrace(item) {
        if (signal.aborted) return;
        if (!item.ok || item.partial) {
          partial = true;
          if (item.name !== 'metaso_scholar_search') notice(item.summary);
        }
      },
    });
    signal.throwIfAborted();
    if (result.interruption) { partial = true; notice(result.interruption); }
    if (initial) {
      publish({ ...current, retrieval: sourceReport(config.sources, result.toolTrace, result.citations),
        retrievalFallbackReason: result.fallbackReason,
        searchContext: clinicalContext.trim().slice(0, 900) || undefined });
      if (!result.fallback) onStep('planning', 'done');
      onStep('searching', partial || !result.citations.length ? 'warning' : 'done',
        result.citations.length ? `${result.citations.length} 条候选` : '未取得可用文献');
      onStep('filtering', 'active');
    }
    const { papers, media } = splitEvidence(result.citations);
    const selected = filterRelevantCitations(papers, terms ? terms.join('\n') : query,
      initial ? 12 : 8, config.sourceWeights);
    if (initial) onStep('filtering', selected.length ? 'done' : 'warning', `保留 ${selected.length} 篇`);
    if (!initial && !selected.length && partial) throw new SearchToolError('补检未完成');
    return { papers: enrichCitationSnippets(selected), media: media.slice(0, 12) };
  }

  let candidates = current.citations || [];
  if (retrieve) {
    try {
      const found = await search(user.content);
      candidates = found.papers;
      publish({ ...current, citations: candidates.length ? candidates : undefined,
        mediaCitations: found.media.length ? found.media : undefined });
      if (!candidates.length) notice('本轮未取得可用于正文的相关文献，回答未获联网文献支持。');
    } catch (err) {
      signal.throwIfAborted();
      if (!current.retrieval) publish({ ...current, retrieval: sourceReport(config.sources, [], []),
        searchContext: clinicalContext.trim().slice(0, 900) || undefined });
      onStep('planning', 'warning', '检索未完成');
      onStep('searching', 'skipped');
      onStep('filtering', 'skipped');
      notice((err instanceof SearchToolError ? err.message : '检索未完成') + '，本轮回答未获联网文献支持。');
    }
  }

  signal.throwIfAborted();
  let documents: EvidenceDocuments = new Map();
  const autoAudit = online && check && candidates.length > 0;
  if (autoAudit) {
    onStep('filtering', 'active', `${continuing ? '沿用' : '已筛选'} ${candidates.length} 篇，正在查阅公开文献`);
    const loaded = await readEvidenceDocuments(candidates, signal, (done, total) => {
      onStep('filtering', 'active', `正在查阅公开文献，已处理 ${done}/${total} 篇`);
    });
    documents = loaded.documents;
    // 续写必须沿用原来的候选编号。新一轮可通过原文 DOI 和 PDF 地址再次去重。
    candidates = continuing ? loaded.citations : preferOriginals(
      dedupeCitationsByUrl(loaded.citations.filter(c => c.pdfStatus !== 'mismatch')), documents);
    publish({ ...current, citations: candidates.length ? candidates : undefined });
    onStep('filtering', candidates.length ? 'done' : 'warning', '保留 ' + candidates.length + ' 篇');
    if (!candidates.length) notice('本轮未取得可用于正文的相关文献，回答未获联网文献支持。');
    if (loaded.citations.some(c => c.pdfStatus === 'mismatch')) notice('有 PDF 与题录标识冲突，已从写作依据中排除。');
  }
  onStep('generating', 'active', continuing ? '正在续写上次回复' : '正在等待模型回复');
  const input = skip && followUp && !explicitlyDeclinesSearch(user.content)
    ? buildSkipLitFollowUpNote(user.content) : user.content;
  const messages = buildApiMessages({
    systemContent: options.mode === 'consultation'
      ? buildConsultationSystemPrompt(patientInfo || undefined)
      : buildFreeChatSystemPrompt(patientInfo || undefined),
    history: prior, latestUser: user, latestUserText: buildEvidencePrompt(input, writingEvidence(candidates, documents, query)),
  });
  if (continuing) {
    messages.push({ role: 'assistant', content: current.content }, {
      role: 'user', content: '上次输出中断。紧接末尾继续完成回答，只写新增内容，不要重复已有段落。保持原文的结构和本轮参考文献编号。',
    });
  }
  const vision = messages.some((m) => Array.isArray(m.content));
  const model = vision && !isVisionModel(provider?.model) ? VISION_MODEL : provider?.model;
  let finished = false;
  let failure = '回复未完整生成';
  try {
    // 首包和流中空闲分别限时，持续出字的长回答没有整体时限。
    const response = await withSearchTimeout(signal, 90_000, async (bounded) => {
      const res = await fetch('/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...credentials, messages, model }), signal: bounded,
      });
      if (!res.ok) {
        void res.body?.cancel().catch(() => {});
        throw new SearchRequestError(res.status, '生成请求失败');
      }
      return res;
    });
    await parseSSEStream(response, {
      onContent: (chunk) => {
        if (!current.content || (continuing && current.content === options.assistant.content)) {
          onStep('generating', 'active', '正在撰写回复');
        }
        publish({ ...current, content: current.content + chunk });
      },
      onReasoning: (chunk) => publish({ ...current, reasoning: (current.reasoning || '') + chunk }),
      onDone: () => { finished = true; },
      onError: (error) => { failure = error; },
    }, signal);
  } catch (err) {
    signal.throwIfAborted();
    failure = generationProblem(err);
  }
  signal.throwIfAborted();
  if (!finished) {
    publish({ ...current, generation: 'interrupted', generationError: failure });
    onStep('generating', 'warning', '生成中断');
    onStep('gapsearch', 'skipped');
    onStep('factcheck', 'skipped');
    return;
  }

  const draft = completeDraft(current, candidates, check, autoAudit);
  if (current.retrieval?.length && candidates.length && !draft.citations?.length) {
    warnings.add('本条回复未引用联网文献，请核对关键结论。');
  }
  publish(draft);
  onStep('generating', 'done');
  if (!check) return;
  if (scan) onStep('gapsearch', 'active', '扫描证据缺口');
  const verify = evidenceReviewer(settings, signal);
  const reviewed = await reviewDraft({
    draft, userQuestion: user.content, signal,
    patientInfo: [patientInfo, buildAgentConversationContext(prior.filter((m) => m.role === 'user'), 2400)]
      .filter(Boolean).join('\n\n'),
    verify,
    forReview: (pool) => writingEvidence(pool, documents, query),
    supplement: scan ? search : undefined,
    onScan: (detail, done, failed) => onStep('gapsearch', failed ? 'warning' : done ? 'done' : 'active', detail),
    onReview(message) {
      publish(message);
      onStep('factcheck', 'active', '正在核对关键表述和数值');
    },
  });
  publish(reviewed);
  if (autoAudit && reviewed.citations?.length) {
    onStep('factcheck', 'active', '逐句核对正文与引文');
    publish(await auditEvidence(reviewed, verify, signal, documents,
      detail => onStep('factcheck', 'active', detail)));
  }
  const incomplete = reviewed.factCheck?.status === 'incomplete';
  const conflict = current.evidenceChecks?.some(c => c.status === 'conflict');
  const issues = reviewed.factCheck?.issues.length || 0;
  const detail = incomplete ? '复核未完成' : conflict ? '发现引文冲突' : issues ? `有 ${issues} 条复核意见` :
    current.evidenceChecks?.length ? `已处理 ${current.evidenceChecks.length} 处引用` : '已复核正文';
  onStep('factcheck', incomplete || conflict || issues ? 'warning' : 'done', detail);
}
