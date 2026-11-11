'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import ChatMessage from '@/components/ChatMessage';
import ChatInput from '@/components/ChatInput';
import ModeToggle from '@/components/ModeToggle';
import BrandMark from '@/components/BrandMark';
import LiteratureSelector from '@/components/LiteratureSelector';
import Sidebar from '@/components/Sidebar';
import AgentWorkflowBar, {
  createInitialWorkflow,
  setWorkflowStep,
  type WorkflowStepState,
} from '@/components/AgentWorkflowBar';
import PatientForm, {
  EMPTY_PATIENT_FORM,
  formatPatientForm,
  type PatientFormData,
} from '@/components/PatientForm';
import { ChatMessage as ChatMessageType, ChatMode, Citation, Conversation, LiteratureConfig, MessageImage } from '@/lib/types';
import { loadSettings, saveSettings, getActiveProvider } from '@/lib/settings';
import { buildConsultationSystemPrompt } from '@/lib/skill-content';
import { buildFreeChatSystemPrompt, VISION_MODEL, isVisionModel } from '@/lib/constants';
import { parseSSEStream } from '@/lib/stream-parser';
import { detectSensitiveWord } from '@/lib/sensitive-filter';
import { filterRelevantCitations } from '@/lib/relevance-filter';
import {
  buildAgentConversationContext,
  buildLiteratureFilterQuery,
  buildSkipLitFollowUpNote,
  shouldSkipLiteratureSearch,
} from '@/lib/query-intent';
import {
  extractCitedRefIndices,
  formatNumberedCitations,
  pruneCitationsToReferenced,
  sanitizeEvidenceMarkers,
} from '@/lib/citation-utils';
import { appendCitationsPreserveOrder } from '@/lib/citation-quality';
import { groundCitationMarkers } from '@/lib/citation-grounding';
import {
  annotateFactCheckIssues,
  buildEvidenceAlignMessages,
  buildFactCheckMessages,
  buildGapExtractMessages,
  buildGapSearchAgentInput,
  parseEvidenceAlignResponse,
  parseFactCheckResponse,
  parseGapSearchResponse,
  type EvidenceGap,
} from '@/lib/reply-fact-check';
import { buildApiMessages } from '@/lib/build-api-messages';
import { runSearchAgent } from '@/lib/run-search-agent';
import {
  listConversations,
  getConversation,
  saveConversation,
  deleteConversations,
  clearAllConversations,
  createConversation,
  generateTitle,
  getActiveConversationId,
  setActiveConversationId,
} from '@/lib/history';
import { SAMPLE_CASES } from '@/lib/sample-cases';
import type { AppSettings } from '@/lib/types';
import {
  buildConversationMarkdown,
  defaultExportFilename,
  downloadTextFile,
  openConversationPrintView,
} from '@/lib/export-conversation';
import { DEFAULT_SOURCE_WEIGHTS, normalizeSourceWeights } from '@/lib/source-weights';
import { DEFAULT_METASO_SCOPES, normalizeMetasoScopes } from '@/lib/metaso-search';

const HISTORY_HINT_KEY = 'anesthesia-history-hint-seen';

const DEFAULT_LIT_CONFIG: LiteratureConfig = {
  enabled: true,
  sources: ['deepseek', 'metaso', 'pubmed'],
  sourceWeights: { ...DEFAULT_SOURCE_WEIGHTS },
  metasoScopes: [...DEFAULT_METASO_SCOPES],
};

// --- Welcome Card ---

function WelcomeCard({
  mode,
  onStartConsult,
  onStartChat,
  onUseSample,
}: {
  mode: ChatMode;
  onStartConsult: () => void;
  onStartChat: () => void;
  onUseSample: (content: string) => void;
}) {
  const modeBtn = (active: boolean) =>
    active
      ? 'rounded-full border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-700 transition-colors hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-900/30 dark:text-blue-400'
      : 'rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300';

  return (
    <div className="flex flex-1 items-center justify-center overflow-y-auto px-4 py-6">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-8">
        <div className="mx-auto mb-4">
          <BrandMark className="mx-auto h-14 w-14 rounded-2xl" iconClassName="h-7 w-7" />
        </div>
        <h2 className="mb-2 text-xl font-semibold text-slate-800 dark:text-slate-100">麻醉科会诊助手</h2>
        <p className="mb-4 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          Skill 约束 + Tool Calls Agent + 三源文献检索（DeepSeek / 秘塔 / PubMed）
          <br className="hidden sm:inline" />
          <span className="sm:hidden"> </span>
          输入患者信息 / 上传 PDF·图片，或一键试用脱敏样例
          <br />
          <span className="text-slate-400">历史对话在左上角「历史」</span>
        </p>
        <div className="mb-5 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={onStartConsult} className={modeBtn(mode === 'consultation')} aria-pressed={mode === 'consultation'}>
            会诊模式
          </button>
          <button type="button" onClick={onStartChat} className={modeBtn(mode === 'freeChat')} aria-pressed={mode === 'freeChat'}>
            问答模式
          </button>
          <a
            href="/settings"
            onClick={(e) => {
              e.preventDefault();
              window.location.assign('/settings');
            }}
            className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300"
          >
            API 设置
          </a>
        </div>
        <div className="border-t border-slate-100 pt-4 text-left dark:border-slate-800">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">演示样例（脱敏）</p>
          <div className="space-y-2">
            {SAMPLE_CASES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  onStartConsult();
                  onUseSample(c.content);
                }}
                className="flex w-full flex-col rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/60 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-blue-700 dark:hover:bg-blue-950/30"
              >
                <span className="text-sm font-medium text-slate-800 dark:text-slate-100">{c.title}</span>
                <span className="text-xs text-slate-500 dark:text-slate-400">{c.summary}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// --- Error Toast ---

function ErrorToast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDismiss, 8000);
    return () => clearTimeout(t);
  }, [onDismiss]);

  return (
    <div className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 animate-[fadeIn_0.2s_ease-out]">
      <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 shadow-lg dark:border-red-800 dark:bg-red-900/50">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-500">
          <path fillRule="evenodd" d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-8-5a.75.75 0 0 1 .75.75v4.5a.75.75 0 0 1-1.5 0v-4.5A.75.75 0 0 1 10 5Zm0 10a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" clipRule="evenodd" />
        </svg>
        <p className="max-w-sm text-sm text-red-700 dark:text-red-300">{message}</p>
        <button onClick={onDismiss} className="ml-2 text-red-400 hover:text-red-600 dark:hover:text-red-300">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-4 w-4">
            <path d="M5.28 4.22a.75.75 0 0 0-1.06 1.06L6.94 8l-2.72 2.72a.75.75 0 1 0 1.06 1.06L8 9.06l2.72 2.72a.75.75 0 1 0 1.06-1.06L9.06 8l2.72-2.72a.75.75 0 0 0-1.06-1.06L8 6.94 5.28 4.22Z" />
          </svg>
        </button>
      </div>
    </div>
  );
}

// --- Main ---

export default function Home() {
  const [messages, setMessages] = useState<ChatMessageType[]>([]);
  const [mode, setMode] = useState<ChatMode>('consultation');
  const [litConfig, setLitConfig] = useState<LiteratureConfig>(DEFAULT_LIT_CONFIG);
  const [isStreaming, setIsStreaming] = useState(false);
  const [workflowSteps, setWorkflowSteps] = useState<WorkflowStepState[]>([]);
  const [workflowVisible, setWorkflowVisible] = useState(false);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [patientForm, setPatientForm] = useState<PatientFormData>(EMPTY_PATIENT_FORM);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showHistoryHint, setShowHistoryHint] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState<string | null>(null);
  const [seedContent, setSeedContent] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const assistantMsgRef = useRef<ChatMessageType | null>(null);
  const autoScrollRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  /** 当前进行中的生成所属对话；防止极端竞态把流式结果写进别的会话 */
  const streamingConvIdRef = useRef<string | null>(null);
  const activeConvIdRef = useRef<string | null>(null);
  const messagesRef = useRef<ChatMessageType[]>([]);
  const modeRef = useRef<ChatMode>(mode);
  const patientFormRef = useRef<PatientFormData>(patientForm);
  const conversationsRef = useRef<Conversation[]>([]);

  useEffect(() => {
    activeConvIdRef.current = activeConvId;
    setActiveConversationId(activeConvId);
  }, [activeConvId]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    patientFormRef.current = patientForm;
  }, [patientForm]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    const s = loadSettings();
    setSettings(s);
    const list = listConversations();
    setConversations(list);
    const stored = localStorage.getItem('theme');
    const isDark = stored === 'dark' || (stored !== 'light' && matchMedia('(prefers-color-scheme:dark)').matches);
    setDarkMode(isDark);
    try {
      const savedLitConfig = localStorage.getItem('litConfig');
      if (savedLitConfig) {
        const parsed = JSON.parse(savedLitConfig) as Partial<LiteratureConfig>;
        const sources = Array.isArray(parsed.sources) ? [...parsed.sources] : [...DEFAULT_LIT_CONFIG.sources];
        // 兼容旧配置：补齐 deepseek 源
        if (!sources.includes('deepseek')) {
          sources.unshift('deepseek');
        }
        setLitConfig({
          // 缺省或异常时默认开启联网
          enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
          sources: sources.length > 0 ? sources : [...DEFAULT_LIT_CONFIG.sources],
          sourceWeights: normalizeSourceWeights(parsed.sourceWeights),
          metasoScopes: normalizeMetasoScopes(
            parsed.metasoScopes?.length ? parsed.metasoScopes : s.metasoScopes
          ),
        });
      } else {
        setLitConfig({
          ...DEFAULT_LIT_CONFIG,
          metasoScopes: normalizeMetasoScopes(s.metasoScopes),
        });
      }
    } catch { /* ignore */ }
    try {
      if (!localStorage.getItem(HISTORY_HINT_KEY)) setShowHistoryHint(true);
    } catch { /* ignore */ }

    // 从上次离开的会话恢复（含生成中途跳转设置页的场景）
    const resumeId = getActiveConversationId();
    const resume = resumeId
      ? list.find((c) => c.id === resumeId) || getConversation(resumeId)
      : undefined;
    if (resume && resume.messages.length > 0) {
      setActiveConvId(resume.id);
      setMessages(resume.messages);
      setMode(resume.mode);
      if (resume.patientForm) {
        setPatientForm({ ...EMPTY_PATIENT_FORM, ...resume.patientForm });
      } else {
        setPatientForm(EMPTY_PATIENT_FORM);
      }
    } else {
      setPatientForm(EMPTY_PATIENT_FORM);
    }

    // 清除旧版全局表单缓存，避免跨会话串台
    try {
      localStorage.removeItem('patientForm');
    } catch { /* ignore */ }

    setHydrated(true);
  }, []);

  /** 按「所属会话 ID」落盘；生成中优先用 streamingConvId，避免写错会话 */
  const persistConversationById = useCallback(
    (convId: string | null, msgs: ChatMessageType[], form: PatientFormData, chatMode: ChatMode) => {
      if (!convId || msgs.length === 0) return;
      const existing = conversationsRef.current.find((c) => c.id === convId);
      saveConversation({
        id: convId,
        title: generateTitle(msgs),
        mode: chatMode,
        messages: msgs,
        patientForm: { ...form },
        createdAt: existing?.createdAt || Date.now(),
        updatedAt: Date.now(),
      });
    },
    []
  );

  /** 离开首页（进设置等）时落盘当前对话，避免内存态丢失 */
  useEffect(() => {
    const persistNow = () => {
      // 若仍在生成，内容属于 streaming 会话，不能误用可能已切换的 active id
      const convId = streamingConvIdRef.current || activeConvIdRef.current;
      const msgs = messagesRef.current;
      if (!convId || msgs.length === 0) return;
      persistConversationById(convId, msgs, patientFormRef.current, modeRef.current);
      setActiveConversationId(convId);
    };

    const onPageHide = () => persistNow();
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);
    return () => {
      persistNow();
      abortRef.current?.abort();
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);
    };
  }, [persistConversationById]);

  const dismissHistoryHint = useCallback(() => {
    setShowHistoryHint(false);
    try {
      localStorage.setItem(HISTORY_HINT_KEY, '1');
    } catch { /* ignore */ }
  }, []);

  const toggleSidebar = useCallback(() => {
    setSidebarOpen((v) => {
      const next = !v;
      if (next) dismissHistoryHint();
      return next;
    });
  }, [dismissHistoryHint]);

  useEffect(() => {
    localStorage.setItem('litConfig', JSON.stringify(litConfig));
  }, [litConfig]);

  const patientInfoText = formatPatientForm(patientForm);

  useEffect(() => {
    const el = chatContainerRef.current;
    if (!el) return;
    const handleScroll = () => {
      const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      autoScrollRef.current = atBottom;
    };
    el.addEventListener('scroll', handleScroll);
    return () => el.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    if (autoScrollRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      localStorage.setItem('theme', next ? 'dark' : 'light');
      return next;
    });
  }, []);

  const refreshHistory = useCallback(() => {
    setConversations(listConversations());
  }, []);

  const saveCurrentConversation = useCallback(
    (
      msgs: ChatMessageType[],
      convId: string | null,
      chatMode: ChatMode,
      form: PatientFormData = patientForm
    ) => {
      if (msgs.length === 0 || !convId) return;
      const existing = conversations.find((c) => c.id === convId);
      const conv: Conversation = {
        id: convId,
        title: generateTitle(msgs),
        mode: chatMode,
        messages: msgs,
        patientForm: { ...form },
        createdAt: existing?.createdAt || Date.now(),
        updatedAt: Date.now(),
      };
      saveConversation(conv);
      refreshHistory();
    },
    [conversations, refreshHistory, patientForm]
  );

  const resetEphemeralUi = useCallback(() => {
    assistantMsgRef.current = null;
    setWorkflowVisible(false);
    setErrorMsg(null);
  }, []);

  const handleNewChat = useCallback(() => {
    if (isStreaming) {
      const fromId = streamingConvIdRef.current || activeConvIdRef.current;
      const fromMsgs = messagesRef.current;
      abortRef.current?.abort();
      abortRef.current = null;
      streamingConvIdRef.current = null;
      setIsStreaming(false);
      persistConversationById(fromId, fromMsgs, patientFormRef.current, modeRef.current);
    } else if (messages.length > 0 && activeConvId) {
      saveCurrentConversation(messages, activeConvId, mode, patientForm);
    }
    setMessages([]);
    messagesRef.current = [];
    setActiveConvId(null);
    activeConvIdRef.current = null;
    setPatientForm(EMPTY_PATIENT_FORM);
    resetEphemeralUi();
    setSidebarOpen(false);
  }, [isStreaming, messages, activeConvId, mode, patientForm, saveCurrentConversation, persistConversationById, resetEphemeralUi]);

  const handleSelectConversation = useCallback(
    (id: string) => {
      if (id === activeConvId) {
        setSidebarOpen(false);
        return;
      }

      // 生成中切换：先中止并按「生成所属会话」落盘，再加载目标会话，避免 A 的流写入 B
      if (isStreaming) {
        const fromId = streamingConvIdRef.current || activeConvIdRef.current;
        const fromMsgs = messagesRef.current;
        abortRef.current?.abort();
        abortRef.current = null;
        streamingConvIdRef.current = null; // 让仍在飞的 patch 全部 no-op
        setIsStreaming(false);
        persistConversationById(fromId, fromMsgs, patientFormRef.current, modeRef.current);
      } else if (messages.length > 0 && activeConvId) {
        saveCurrentConversation(messages, activeConvId, mode, patientForm);
      }

      const conv = conversations.find((c) => c.id === id) || getConversation(id);
      if (!conv) return;
      setMessages(conv.messages);
      messagesRef.current = conv.messages;
      setMode(conv.mode);
      setActiveConvId(conv.id);
      activeConvIdRef.current = conv.id;
      // 按对话恢复表单；旧记录无快照则清空，避免 A 的表单串到 B
      setPatientForm(conv.patientForm ? { ...EMPTY_PATIENT_FORM, ...conv.patientForm } : EMPTY_PATIENT_FORM);
      resetEphemeralUi();
      setSidebarOpen(false);
    },
    [
      isStreaming,
      messages,
      activeConvId,
      mode,
      patientForm,
      conversations,
      saveCurrentConversation,
      persistConversationById,
      resetEphemeralUi,
    ]
  );

  const handleDeleteConversations = useCallback(
    (ids: string[]) => {
      deleteConversations(ids);
      if (activeConvId && ids.includes(activeConvId)) {
        setMessages([]);
        setActiveConvId(null);
        setPatientForm(EMPTY_PATIENT_FORM);
        resetEphemeralUi();
      }
      refreshHistory();
    },
    [activeConvId, refreshHistory, resetEphemeralUi]
  );

  const handleClearAllHistory = useCallback(() => {
    clearAllConversations();
    setMessages([]);
    setActiveConvId(null);
    setPatientForm(EMPTY_PATIENT_FORM);
    resetEphemeralUi();
    refreshHistory();
  }, [refreshHistory, resetEphemeralUi]);

  const handleModeChange = useCallback((next: ChatMode) => {
    setMode(next);
    // 会诊场景一般需要证据：切入会诊时默认打开联网（问答模式保留用户当前开关）
    if (next === 'consultation') {
      setLitConfig((c) => (c.enabled ? c : { ...c, enabled: true }));
    }
  }, []);

  const handleStartConsult = useCallback(() => {
    handleModeChange('consultation');
  }, [handleModeChange]);

  const handleStartChat = useCallback(() => {
    handleModeChange('freeChat');
  }, [handleModeChange]);
  const handleUseSample = useCallback((content: string) => {
    setSeedContent(content);
  }, []);

  const conversationTitle = useCallback(() => {
    // 导出用更长标题（首行病例），侧边栏仍用较短 generateTitle
    return generateTitle(messages, 72) || '未命名对话';
  }, [messages]);

  const handleExportMarkdown = useCallback(() => {
    if (messages.length === 0) return;
    const title = conversationTitle();
    const md = buildConversationMarkdown({ title, mode, messages });
    downloadTextFile(defaultExportFilename(title), md);
  }, [messages, mode, conversationTitle]);

  const handleExportPrint = useCallback(() => {
    if (messages.length === 0) return;
    openConversationPrintView({ title: conversationTitle(), mode, messages });
  }, [messages, mode, conversationTitle]);

  const handleStop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    streamingConvIdRef.current = null;
    setIsStreaming(false);
    setWorkflowVisible(false);
    if (assistantMsgRef.current && !assistantMsgRef.current.content.trim()) {
      assistantMsgRef.current = {
        ...assistantMsgRef.current,
        content: '（已停止生成）',
      };
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantMsgRef.current!.id ? { ...assistantMsgRef.current! } : m))
      );
    }
  }, []);

  const handleEditMessage = useCallback((msgId: string) => {
    if (isStreaming) return;
    const idx = messages.findIndex((m) => m.id === msgId);
    if (idx === -1) return;
    const editedMsg = messages[idx];
    setMessages(messages.slice(0, idx));
    setEditingContent(editedMsg.content);
  }, [isStreaming, messages]);

  const searchPubMed = useCallback(async (query: string, signal?: AbortSignal): Promise<Citation[]> => {
    try {
      const res = await fetch('/api/pubmed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, maxResults: 8 }),
        signal,
      });
      if (!res.ok) {
        console.warn('[PubMed] 搜索失败:', res.status);
        setErrorMsg(`PubMed 文献检索失败 (HTTP ${res.status})，将使用其他数据源`);
        return [];
      }
      const data = await res.json();
      return (data.articles || []).map((a: { title: string; link: string; date?: string; authors?: string[]; journal?: string; pmid?: string }) => ({
        title: a.title,
        link: a.link,
        date: a.date,
        authors: a.authors,
        journal: a.journal,
        pmid: a.pmid,
        source: 'pubmed' as const,
      }));
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      const msg = err instanceof Error ? err.message : '未知错误';
      console.warn('[PubMed] 搜索异常:', msg);
      setErrorMsg(`PubMed 文献检索出错: ${msg}`);
      return [];
    }
  }, []);

  // --- Search Metaso（官方 /api/v1/search，按开启的 scope 并发）---
  const searchMetaso = useCallback(async (query: string, multiQuery: boolean, signal?: AbortSignal): Promise<{ content: string; citations: Citation[] }> => {
    try {
      const metasoKey = settings?.metasoApiKey || '';
      const scopes = normalizeMetasoScopes(
        litConfig.metasoScopes?.length ? litConfig.metasoScopes : settings?.metasoScopes
      );
      const fetchBody: Record<string, unknown> = { query, multiQuery, scopes };
      if (metasoKey) {
        fetchBody.apiKey = metasoKey;
      }
      const res = await fetch('/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fetchBody),
        signal,
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        content?: string;
        citations?: Citation[];
      };
      if (!res.ok) {
        console.warn('[Metaso] 搜索失败:', res.status, data.error || '');
        setErrorMsg(
          `秘塔检索失败 (HTTP ${res.status})${data.error ? `：${data.error.slice(0, 120)}` : ''}，将使用其他数据源`
        );
        return { content: '', citations: [] };
      }
      const citations = (Array.isArray(data.citations) ? data.citations : []).map((c) => ({
        ...c,
        source: 'metaso' as const,
      }));
      return { content: typeof data.content === 'string' ? data.content : '', citations };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      const msg = err instanceof Error ? err.message : '未知错误';
      console.warn('[Metaso] 搜索异常:', msg);
      setErrorMsg(`秘塔检索出错: ${msg}`);
      return { content: '', citations: [] };
    }
  }, [settings?.metasoApiKey, settings?.metasoScopes, litConfig.metasoScopes]);

  const searchDeepSeekWeb = useCallback(async (query: string, oriQuestion?: string, signal?: AbortSignal): Promise<Citation[]> => {
    try {
      const provider = settings ? getActiveProvider(settings) : null;
      const res = await fetch('/api/deepseek-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          ori_question: (oriQuestion || '').slice(0, 128),
          count: 8,
          apiKey: provider?.apiKey || '',
        }),
        signal,
      });
      if (!res.ok) {
        console.warn('[DeepSeek Search]', res.status);
        setErrorMsg('DeepSeek 联网搜索失败，已跳过该数据源');
        return [];
      }
      const data = await res.json();
      return (data.articles || []).map((a: Citation) => ({
        ...a,
        source: 'deepseek' as const,
      }));
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      console.warn('[DeepSeek Search]', err);
      setErrorMsg('DeepSeek 联网搜索异常，已跳过该数据源');
      return [];
    }
  }, [settings]);

  const fetchDeepSeekPage = useCallback(async (url: string, signal?: AbortSignal) => {
    try {
      const provider = settings ? getActiveProvider(settings) : null;
      const res = await fetch('/api/deepseek-fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, apiKey: provider?.apiKey || '' }),
        signal,
      });
      if (!res.ok) return null;
      const data = await res.json();
      return { title: String(data.title || ''), content: String(data.content || '') };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      return null;
    }
  }, [settings]);

  const handleSend = useCallback(
    async (
      userContent: string,
      sendOptions?: { images?: MessageImage[]; historyOverride?: ChatMessageType[] }
    ) => {
      if (isStreaming || !settings) return;
      if (!userContent.trim() && !(sendOptions?.images?.length)) return;

      const sensitiveHit = detectSensitiveWord(userContent);
      if (sensitiveHit) {
        setErrorMsg('您的输入包含敏感词汇，请重新提问。');
        return;
      }

      setEditingContent(null);

      let convId = activeConvId;
      if (!convId) {
        const newConv = createConversation(mode);
        convId = newConv.id;
        setActiveConvId(convId);
      }

      const baseHistory = sendOptions?.historyOverride ?? messages;
      const images = sendOptions?.images;
      const userMsg: ChatMessageType = {
        id: Date.now().toString(),
        role: 'user',
        content: userContent,
        images,
        timestamp: Date.now(),
      };
      const assistantMsg: ChatMessageType = { id: (Date.now() + 1).toString(), role: 'assistant', content: '', timestamp: Date.now() };

      assistantMsgRef.current = assistantMsg;
      autoScrollRef.current = true;
      const nextMessages = [...baseHistory, userMsg, assistantMsg];
      setMessages(nextMessages);
      messagesRef.current = nextMessages;
      setIsStreaming(true);
      streamingConvIdRef.current = convId;
      activeConvIdRef.current = convId;
      setActiveConversationId(convId);
      // 发送即落盘，避免生成中途离开页面丢会话
      saveCurrentConversation(nextMessages, convId, mode, patientForm);

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const { signal } = controller;

      /** 仅当仍停留在本轮所属对话时才写 UI，避免串会话 */
      const stillOnThisConv = () =>
        streamingConvIdRef.current === convId && activeConvIdRef.current === convId;

      const patchAssistant = (next: ChatMessageType) => {
        if (!stillOnThisConv()) return;
        assistantMsgRef.current = next;
        setMessages((prev) => prev.map((m) => (m.id === assistantMsg.id ? { ...next } : m)));
      };

      const endStream = () => {
        setIsStreaming(false);
        abortRef.current = null;
        streamingConvIdRef.current = null;
        setTimeout(() => setWorkflowVisible(false), 1400);
      };

      /** 停止/结束时都要裁附录并旁路保留多媒体，避免半成品池挂在正文上 */
      const citationPoolRef = { current: [] as Citation[] };
      const finalizeAssistantAppendix = () => {
        if (!stillOnThisConv() || !assistantMsgRef.current) return;
        const cur = assistantMsgRef.current;
        if (!cur.content?.trim() || cur.content.includes('（已停止生成）')) return;
        const pool =
          citationPoolRef.current.length > 0
            ? citationPoolRef.current
            : cur.citations || [];
        if (pool.length === 0) return;
        const cleaned = sanitizeEvidenceMarkers(cur.content || '', pool.length);
        const pruned = pruneCitationsToReferenced(cleaned, pool);
        const keptLinks = new Set(
          (pruned.citations || []).map((c) => (c.link || '').toLowerCase())
        );
        const mediaCitations = pool.filter(
          (c) =>
            (c.metasoScope === 'image' || c.metasoScope === 'video') &&
            c.link &&
            !keptLinks.has(c.link.toLowerCase())
        );
        patchAssistant({
          ...cur,
          content: pruned.content,
          ...(pruned.citations.length > 0
            ? { citations: pruned.citations }
            : { citations: undefined }),
          ...(mediaCitations.length > 0
            ? { mediaCitations }
            : { mediaCitations: undefined }),
        });
      };

      const markStopped = () => {
        if (stillOnThisConv() && assistantMsgRef.current && !assistantMsgRef.current.content.trim()) {
          patchAssistant({ ...assistantMsgRef.current, content: '（已停止生成）' });
        } else {
          finalizeAssistantAppendix();
        }
        endStream();
        setWorkflowVisible(false);
      };

      try {
        let finalUserContent = userContent;
        let literatureCitations: Citation[] = [];
        const setLitPool = (pool: Citation[]) => {
          literatureCitations = pool;
          citationPoolRef.current = pool;
        };

        // 联网检索：总开关 + 源；总结/改写类追问自动跳过，避免检索跑偏
        const activeSources = litConfig.sources.length
          ? litConfig.sources
          : (['deepseek', 'metaso', 'pubmed'] as LiteratureConfig['sources']);
        const isFollowUp = baseHistory.some((m) => m.role === 'assistant' && m.content.trim());
        const skipLitIntent = shouldSkipLiteratureSearch(userContent, isFollowUp);
        const withLiterature =
          litConfig.enabled && activeSources.length > 0 && !skipLitIntent;

        if (skipLitIntent && litConfig.enabled) {
          setErrorMsg('本轮为总结/确认类追问，已自动跳过联网检索（基于上文作答）');
        }

        const factCheckOn = settings.replyFactCheckEnabled !== false;
        // 复核前可对「既非 Skill 也非已有文献」的主张再联网找依据（需联网开）
        const gapSearchOn =
          factCheckOn && litConfig.enabled && activeSources.length > 0 && !skipLitIntent;
        let steps = createInitialWorkflow(withLiterature, factCheckOn, gapSearchOn);
        setWorkflowSteps(steps);
        setWorkflowVisible(true);

        if (withLiterature) {
          try {
            const provider = getActiveProvider(settings);
            steps = setWorkflowStep(steps, 'planning', 'active', 'Tool Calls 规划');
            setWorkflowSteps(steps);

            await Promise.resolve();
            if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
            steps = setWorkflowStep(steps, 'planning', 'done');
            steps = setWorkflowStep(steps, 'searching', 'active', 'Agent 调工具');
            setWorkflowSteps(steps);

            const conversationContext = isFollowUp
              ? buildAgentConversationContext(messages)
              : undefined;

            const agentResult = await runSearchAgent({
              userInput: userContent,
              conversationContext,
              sources: activeSources,
              provider: provider
                ? { apiUrl: provider.apiUrl, apiKey: provider.apiKey, model: provider.model }
                : undefined,
              executor: {
                deepseekSearch: (q, ori) => searchDeepSeekWeb(q, ori, signal),
                deepseekFetch: (url) => fetchDeepSeekPage(url, signal),
                metasoSearch: (q) => searchMetaso(q, false, signal),
                pubmedSearch: (q) => searchPubMed(q, signal),
              },
              signal,
              onTrace: (item) => {
                setWorkflowSteps((prev) =>
                  setWorkflowStep(prev, 'searching', 'active', item.summary.slice(0, 36))
                );
              },
            });

            steps = setWorkflowStep(
              steps,
              'searching',
              'done',
              `${agentResult.toolTrace.length} 次工具`
            );
            steps = setWorkflowStep(steps, 'filtering', 'active', '相关度过滤');
            setWorkflowSteps(steps);

            // 追问时并入上文病例文本做相关度过滤，避免短句打分失真
            const filterQuery = buildLiteratureFilterQuery(baseHistory, userContent);
            setLitPool(
              filterRelevantCitations(
                agentResult.citations,
                filterQuery,
                10,
                litConfig.sourceWeights
              )
            );

            steps = setWorkflowStep(steps, 'filtering', 'done', `保留 ${literatureCitations.length}`);
            setWorkflowSteps(steps);

            if (literatureCitations.length === 0) {
              setErrorMsg(
                agentResult.citations.length > 0
                  ? '检索有结果，但相关度过滤后未保留可用引用；将主要依据 Skill/上文生成，请勿当作已引用文献。可调整检索源权重或补充关键词后重试。'
                  : '本轮联网未获得可用文献；将主要依据 Skill/上文生成。可检查密钥、检索源或稍后重试。'
              );
            }

            {
              const parts: string[] = [];
              const hasCites = literatureCitations.length > 0;

              if (agentResult.toolTrace.length > 0) {
                parts.push(
                  `[Agent工具轨迹]\n${agentResult.toolTrace.map((t, i) => `${i + 1}. ${t.summary}`).join('\n')}`
                );
              }

              if (hasCites) {
                const n = literatureCitations.length;
                parts.push(
                  `[参考文献/联网结果]（仅允许引用编号 1–${n}。**硬规则**：只有主张中的关键数字/结论能在该条「可核对摘录」或标题里找到对应表述时，才可标 [参考文献 k]；对不上就不要挂编号，改用 Skill 或 [来源: 证据不足/未核实]。禁止把 Skill 内容硬挂文献。一条结论通常 0～2 个编号。）\n${formatNumberedCitations(literatureCitations)}`
                );
                // 有编号列表时才附摘要，并标明不可单独当编号引用，避免散文冒充证据
                if (agentResult.metasoContent?.trim()) {
                  parts.push(
                    `[秘塔学术检索原文（未经验证摘要）]\n（仅供理解背景；引用必须使用上方 [参考文献 k]，禁止把本段当作可编号文献。）\n${agentResult.metasoContent}`
                  );
                }
                if (agentResult.agentSummary?.trim()) {
                  parts.push(
                    `[检索Agent小结（未经验证）]\n（不得单独作为 [参考文献 k]；与编号列表冲突时以编号列表为准并写明分歧。）\n${agentResult.agentSummary}`
                  );
                }
              } else {
                // 0 引用：不注入秘塔/Agent 散文，堵住「看起来像有证据」通道
                parts.push(
                  '[参考文献/联网结果]\n（本轮无可用编号文献。禁止输出任何 [参考文献 k]。请基于 Skill/内置知识与病例作答；Skill 来源标 [来源: Skill/内置知识（未核对最新版）]，无核对依据标 [来源: 证据不足/未核实]；禁止标「专家经验」伪装权威。）'
                );
              }

              parts.push(`[用户问题]\n${userContent}`);
              if (isFollowUp) {
                parts.push(
                  '这是多轮对话中的追问。请结合上文已讨论内容作答，不要无故重复整份会诊意见；必要时可补充或修正。'
                );
              }
              parts.push(
                [
                  '依据必须三选一，禁止无来源的确定数字（防瞎编）：',
                  '（A）Skill/内置知识→[来源: Skill/内置知识（未核对最新版）]，检索未覆盖也可保留 Skill 内容；',
                  hasCites
                    ? '（B）主张能在该条可核对摘录/标题中对上→[参考文献 k]；摘录没有的数字禁止挂编号；'
                    : '（B）本轮无编号文献→禁止任何 [参考文献 k]；',
                  '（C）既非 Skill 也非检索→只能 [来源: 证据不足/未核实]，或写请核对说明书/指南；禁止标「专家经验」伪装权威，禁止伪装成 Skill/文献，禁止编造确定剂量。',
                  '剂量/评分/PPO 须有 A/B 依据或可复核计算；若 Skill 与检索冲突：写明「证据分歧」与采信理由，勿静默选边。',
                ].join('')
              );
              finalUserContent = parts.join('\n\n');
            }
          } catch (err) {
            if (err instanceof Error && err.name === 'AbortError') throw err;
            console.warn('[SearchAgent]', err);
            setErrorMsg('联网检索 Agent 出错，将基于对话上下文直接生成回复');
            steps = steps.map((s) =>
              s.id === 'generating' ? s : { ...s, status: s.status === 'pending' ? 'skipped' : s.status }
            );
            setWorkflowSteps(steps);
          }
        } else if (isFollowUp) {
          finalUserContent = skipLitIntent
            ? buildSkipLitFollowUpNote(userContent)
            : `${userContent}\n\n（说明：用户关闭了本轮联网检索。请严格基于此前对话中的患者信息与建议作答，保持前后一致。）`;
        }

        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');

        steps = setWorkflowStep(steps, 'generating', 'active', mode === 'consultation' ? '会诊意见' : '回答');
        setWorkflowSteps(steps);

        const systemContent =
          mode === 'consultation'
            ? buildConsultationSystemPrompt(patientInfoText || undefined)
            : buildFreeChatSystemPrompt(patientInfoText || undefined);

        const historyForApi = [...baseHistory, userMsg];
        const apiMessages = buildApiMessages({
          systemContent,
          history: historyForApi,
          latestUser: userMsg,
          latestUserText: finalUserContent,
        });

        const provider = getActiveProvider(settings);
        const chatBody: Record<string, unknown> = { messages: apiMessages };
        if (provider && (provider.apiKey || provider.apiUrl || provider.model)) {
          if (provider.apiUrl) chatBody.apiUrl = provider.apiUrl;
          if (provider.apiKey) chatBody.apiKey = provider.apiKey;
          if (images?.length && !isVisionModel(provider.model)) {
            chatBody.model = VISION_MODEL;
          } else if (provider.model) {
            chatBody.model = provider.model;
          }
        } else if (images?.length) {
          chatBody.model = VISION_MODEL;
        }

        const chatRes = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(chatBody),
          signal,
        });

        if (!chatRes.ok) {
          const errData = await chatRes.json().catch(() => ({ error: `HTTP ${chatRes.status}` }));
          const errText = (errData as { error?: string }).error || `请求失败 (${chatRes.status})`;
          let friendlyMsg = errText;
          if (chatRes.status === 401 || chatRes.status === 403) {
            friendlyMsg = 'API Key 无效或已过期，请在设置中检查 API Key 配置';
          } else if (chatRes.status === 429) {
            friendlyMsg = 'API 请求过于频繁，请稍后再试';
          } else if (chatRes.status === 500 || chatRes.status === 502 || chatRes.status === 503) {
            friendlyMsg = 'AI 服务暂时不可用，请稍后重试';
          }
          setErrorMsg(friendlyMsg);
          patchAssistant({ ...assistantMsgRef.current!, content: `**错误**: ${friendlyMsg}` });
          endStream();
          return;
        }

        let streamFailed = false;
        await parseSSEStream(
          chatRes,
          {
            onContent: (chunk) => {
              if (!stillOnThisConv() || !assistantMsgRef.current) return;
              patchAssistant({
                ...assistantMsgRef.current,
                content: assistantMsgRef.current.content + chunk,
              });
            },
            onReasoning: (chunk) => {
              if (!stillOnThisConv() || !assistantMsgRef.current) return;
              patchAssistant({
                ...assistantMsgRef.current,
                reasoning: (assistantMsgRef.current.reasoning || '') + chunk,
              });
            },
            onDone: () => {
              if (!stillOnThisConv() || !assistantMsgRef.current) return;
              const raw = assistantMsgRef.current.content || '';
              let cleaned = sanitizeEvidenceMarkers(raw, literatureCitations.length);
              cleaned = groundCitationMarkers(cleaned, literatureCitations);
              // 先保留完整检索池编号，供后续补检索/事实复核对照；附录裁剪放到流程末尾
              patchAssistant({
                ...assistantMsgRef.current,
                content: cleaned,
                ...(literatureCitations.length > 0 ? { citations: literatureCitations } : {}),
              });
              setWorkflowSteps((prev) => setWorkflowStep(prev, 'generating', 'done'));
            },
            onError: (error) => {
              streamFailed = true;
              let friendlyErr = error;
              if (error.includes('network') || error.includes('fetch')) {
                friendlyErr = '网络连接中断，请检查网络后重试';
              } else if (error.includes('timeout')) {
                friendlyErr = '请求超时，请稍后重试';
              }
              setErrorMsg(friendlyErr);
              if (stillOnThisConv() && assistantMsgRef.current) {
                patchAssistant({
                  ...assistantMsgRef.current,
                  content: assistantMsgRef.current.content + `\n\n**错误**: ${friendlyErr}`,
                });
              }
              endStream();
            },
          },
          signal
        );

        if (signal.aborted) {
          markStopped();
          return;
        }
        if (streamFailed) return;
        if (!stillOnThisConv() || !assistantMsgRef.current) {
          endStream();
          return;
        }

        // 回复前：无据主张先补检索 → 立刻按摘录把依据写进正文 → 复核只划线（不改正文）
        let draft = assistantMsgRef.current.content || '';
        const canFactCheck =
          factCheckOn &&
          draft.trim().length > 0 &&
          !draft.includes('**错误**') &&
          !draft.includes('（已停止生成）');

        const buildVerifyBody = (messages: ReturnType<typeof buildFactCheckMessages>) => {
          const body: Record<string, unknown> = { messages };
          if (provider && (provider.apiKey || provider.apiUrl || provider.model)) {
            if (provider.apiUrl) body.apiUrl = provider.apiUrl;
            if (provider.apiKey) body.apiKey = provider.apiKey;
            if (provider.model && !isVisionModel(provider.model)) {
              body.model = provider.model;
            } else {
              body.model = 'deepseek-chat';
            }
          }
          return body;
        };

        let didGapSearch = false;
        let scannedGaps: EvidenceGap[] = [];

        if (canFactCheck && gapSearchOn) {
          setWorkflowVisible(true);
          setWorkflowSteps((prev) => setWorkflowStep(prev, 'gapsearch', 'active', '扫描无据主张'));
          try {
            const gapRes = await fetch('/api/fact-check', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(
                buildVerifyBody(
                  buildGapExtractMessages({
                    draft,
                    patientInfo: patientInfoText || undefined,
                    existingCitations: literatureCitations,
                  })
                )
              ),
              signal,
            });

            if (signal.aborted) {
              markStopped();
              return;
            }

            if (gapRes.ok) {
              const gapData = (await gapRes.json()) as { content?: string };
              const { queries, gaps } = parseGapSearchResponse(gapData.content || '');
              scannedGaps = gaps;
              if (queries.length > 0) {
                setWorkflowSteps((prev) =>
                  setWorkflowStep(prev, 'gapsearch', 'active', `补检索 ${queries.length} 条`)
                );
                const gapAgent = await runSearchAgent({
                  userInput: buildGapSearchAgentInput({
                    gaps,
                    queries,
                    caseHint: userContent,
                  }),
                  sources: activeSources,
                  provider: provider
                    ? { apiUrl: provider.apiUrl, apiKey: provider.apiKey, model: provider.model }
                    : undefined,
                  executor: {
                    deepseekSearch: (q, ori) => searchDeepSeekWeb(q, ori, signal),
                    deepseekFetch: (url) => fetchDeepSeekPage(url, signal),
                    metasoSearch: (q) => searchMetaso(q, false, signal),
                    pubmedSearch: (q) => searchPubMed(q, signal),
                  },
                  maxRounds: 3,
                  signal,
                  onTrace: (item) => {
                    setWorkflowSteps((prev) =>
                      setWorkflowStep(prev, 'gapsearch', 'active', item.summary.slice(0, 36))
                    );
                  },
                });

                if (signal.aborted) {
                  markStopped();
                  return;
                }

                // 只追加新文献，禁止整体重过滤/重排——否则正文已写的 [参考文献 k] 会指错篇并被后续 grounding 误删
                const filterQuery = buildLiteratureFilterQuery(baseHistory, userContent);
                const newCandidates = filterRelevantCitations(
                  gapAgent.citations,
                  filterQuery,
                  8,
                  litConfig.sourceWeights
                );
                const beforeLen = literatureCitations.length;
                setLitPool(
                  appendCitationsPreserveOrder(literatureCitations, newCandidates, 16)
                );
                didGapSearch = true;
                setWorkflowSteps((prev) =>
                  setWorkflowStep(
                    prev,
                    'gapsearch',
                    'done',
                    `+${literatureCitations.length - beforeLen} 新文献 / 池 ${literatureCitations.length}`
                  )
                );
              } else {
                setWorkflowSteps((prev) => setWorkflowStep(prev, 'gapsearch', 'done', '无缺口'));
              }
            } else {
              setWorkflowSteps((prev) => setWorkflowStep(prev, 'gapsearch', 'done', '扫描跳过'));
            }
          } catch (gapErr) {
            if (gapErr instanceof Error && gapErr.name === 'AbortError') {
              markStopped();
              return;
            }
            console.warn('[GapSearch]', gapErr);
            setWorkflowSteps((prev) => setWorkflowStep(prev, 'gapsearch', 'done', '补检索跳过'));
          }
        } else if (factCheckOn && !gapSearchOn) {
          setWorkflowSteps((prev) => setWorkflowStep(prev, 'gapsearch', 'skipped'));
        }

        // 补检完成后立刻写依据进正文（不把改正文拖到复核）
        if (canFactCheck && didGapSearch && stillOnThisConv() && assistantMsgRef.current) {
          setWorkflowVisible(true);
          setWorkflowSteps((prev) =>
            setWorkflowStep(prev, 'generating', 'active', '按摘录写入依据')
          );
          try {
            const alignRes = await fetch('/api/fact-check', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(
                buildVerifyBody(
                  buildEvidenceAlignMessages({
                    draft,
                    citations: literatureCitations,
                    patientInfo: patientInfoText || undefined,
                    gaps: scannedGaps,
                  })
                )
              ),
              signal,
            });

            if (signal.aborted) {
              markStopped();
              return;
            }

            if (alignRes.ok) {
              const alignData = (await alignRes.json()) as { content?: string };
              const aligned = parseEvidenceAlignResponse(alignData.content || '', draft);
              const beforeRefs = extractCitedRefIndices(draft).length;
              const afterRefs = extractCitedRefIndices(aligned).length;
              // 对齐稿若丢掉过多既有引用则回退；允许引用数略降（补检后重挂编号）
              const keepAligned =
                aligned !== draft &&
                (beforeRefs === 0 ||
                  afterRefs >= beforeRefs ||
                  afterRefs >= Math.max(1, beforeRefs - 2) ||
                  afterRefs >= Math.ceil(beforeRefs * 0.6));
              let cleaned = sanitizeEvidenceMarkers(
                keepAligned ? aligned : draft,
                literatureCitations.length
              );
              if (keepAligned) {
                cleaned = groundCitationMarkers(cleaned, literatureCitations);
              }
              draft = cleaned;
              patchAssistant({
                ...assistantMsgRef.current,
                content: cleaned,
                ...(literatureCitations.length > 0 ? { citations: literatureCitations } : {}),
              });
              setWorkflowSteps((prev) =>
                setWorkflowStep(
                  prev,
                  'generating',
                  'done',
                  keepAligned ? '依据已写入正文' : '保留原稿引用'
                )
              );
            } else {
              console.warn('[EvidenceAlign]', alignRes.status);
              setWorkflowSteps((prev) =>
                setWorkflowStep(prev, 'generating', 'done', '依据对齐跳过')
              );
            }
          } catch (alignErr) {
            if (alignErr instanceof Error && alignErr.name === 'AbortError') {
              markStopped();
              return;
            }
            console.warn('[EvidenceAlign]', alignErr);
            setWorkflowSteps((prev) =>
              setWorkflowStep(prev, 'generating', 'done', '依据对齐跳过')
            );
          }
        }

        if (canFactCheck) {
          setWorkflowVisible(true);
          setWorkflowSteps((prev) =>
            setWorkflowStep(prev, 'factcheck', 'active', '划线标注待核处')
          );
          try {
            const fcRes = await fetch('/api/fact-check', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(
                buildVerifyBody(
                  buildFactCheckMessages({
                    draft,
                    patientInfo: patientInfoText || undefined,
                    userQuestion: userContent,
                    citations: literatureCitations,
                    didGapSearch,
                  })
                )
              ),
              signal,
            });

            if (signal.aborted) {
              markStopped();
              return;
            }

            if (fcRes.ok) {
              const fcData = (await fcRes.json()) as { content?: string; error?: string };
              // LLM 只报问题；客户端用关键数字/短语在原文定位划线（不改正文）
              const parsed = parseFactCheckResponse(fcData.content || '', draft);
              const cleaned = sanitizeEvidenceMarkers(draft, literatureCitations.length);
              const annotated = annotateFactCheckIssues(cleaned, parsed.issues);
              const issues = parsed.issues.map((issue, i) => ({
                ...issue,
                quote: annotated.resolvedQuotes[i] || issue.quote,
              }));
              patchAssistant({
                ...assistantMsgRef.current,
                content: annotated.content,
                factCheck: {
                  status: parsed.status,
                  issues,
                },
                ...(literatureCitations.length > 0 ? { citations: literatureCitations } : {}),
              });
              setWorkflowSteps((prev) =>
                setWorkflowStep(
                  prev,
                  'factcheck',
                  'done',
                  parsed.status === 'revised'
                    ? `待核对 ${parsed.issues.length || 1} 处`
                    : '通过'
                )
              );
            } else {
              const errData = (await fcRes.json().catch(() => ({}))) as { error?: string };
              console.warn('[FactCheck]', errData.error || fcRes.status);
              setWorkflowSteps((prev) => setWorkflowStep(prev, 'factcheck', 'done', '复核跳过'));
              setErrorMsg('事实复核未完成，已展示生成稿；请人工核对剂量与引用。');
            }
          } catch (fcErr) {
            if (fcErr instanceof Error && fcErr.name === 'AbortError') {
              markStopped();
              return;
            }
            console.warn('[FactCheck]', fcErr);
            setWorkflowSteps((prev) => setWorkflowStep(prev, 'factcheck', 'done', '复核跳过'));
            setErrorMsg('事实复核出错，已展示生成稿；请人工核对剂量与引用。');
          }
        } else if (factCheckOn) {
          setWorkflowSteps((prev) => setWorkflowStep(prev, 'factcheck', 'skipped'));
        }

        finalizeAssistantAppendix();
        endStream();
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          markStopped();
          return;
        }
        const errMsg = err instanceof Error ? err.message : '未知错误';
        let friendlyErr = errMsg;
        if (errMsg.includes('Failed to fetch') || errMsg.includes('NetworkError')) {
          friendlyErr = '无法连接到服务器，请检查网络连接';
        }
        setErrorMsg(friendlyErr);
        if (stillOnThisConv() && assistantMsgRef.current) {
          patchAssistant({ ...assistantMsgRef.current, content: `**错误**: ${friendlyErr}` });
        }
        endStream();
      }
    },
    [
      isStreaming,
      settings,
      mode,
      litConfig,
      messages,
      activeConvId,
      patientForm,
      saveCurrentConversation,
      searchMetaso,
      searchPubMed,
      searchDeepSeekWeb,
      fetchDeepSeekPage,
      patientInfoText,
    ]
  );

  const handleRegenerate = useCallback(
    (assistantMsgId: string) => {
      if (isStreaming) return;
      const idx = messages.findIndex((m) => m.id === assistantMsgId);
      if (idx <= 0) return;
      let userIdx = idx - 1;
      while (userIdx >= 0 && messages[userIdx].role !== 'user') userIdx -= 1;
      if (userIdx < 0) return;
      const userMsg = messages[userIdx];
      void handleSend(userMsg.content, {
        images: userMsg.images,
        historyOverride: messages.slice(0, userIdx),
      });
    },
    [isStreaming, messages, handleSend]
  );

  // 流式过程节流落盘 + 结束时再存一次；落盘 ID 与生成会话对齐，防止串台
  useEffect(() => {
    if (messages.length === 0) return;
    const convId = isStreaming
      ? streamingConvIdRef.current || activeConvId
      : activeConvId;
    if (!convId) return;
    if (!isStreaming) {
      saveCurrentConversation(messages, convId, mode);
      return;
    }
    const t = window.setTimeout(() => {
      const id = streamingConvIdRef.current || activeConvIdRef.current;
      if (!id) return;
      persistConversationById(id, messagesRef.current, patientFormRef.current, modeRef.current);
    }, 1500);
    return () => window.clearTimeout(t);
  }, [isStreaming, messages, activeConvId, mode, saveCurrentConversation, persistConversationById]);

  const inputPlaceholder = workflowVisible && isStreaming
    ? 'Agent 工作流执行中...'
    : isStreaming
      ? '正在生成回复...'
      : mode === 'consultation'
        ? '输入患者信息开始会诊，支持 PDF/图片自动提取...'
        : '输入麻醉相关问题...';

  const activeProvider = settings ? getActiveProvider(settings) : undefined;

  return (
    <div className="flex h-dvh overflow-hidden pt-[env(safe-area-inset-top)]">
      <Sidebar
        open={sidebarOpen}
        conversations={conversations}
        activeId={activeConvId}
        onSelect={handleSelectConversation}
        onNew={handleNewChat}
        onDelete={handleDeleteConversations}
        onClearAll={handleClearAllHistory}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col bg-slate-50 dark:bg-slate-950">
        {/* Header：手机端拆成两行，避免历史/品牌/导出与右侧工具挤爆 */}
        <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/80 backdrop-blur-sm dark:border-slate-700 dark:bg-slate-900/80">
          <div className="flex items-center gap-1.5 px-2.5 py-2 sm:gap-3 sm:px-4 sm:py-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={toggleSidebar}
                  className={`flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors sm:gap-1.5 sm:px-2.5 ${
                    sidebarOpen
                      ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                  title="历史对话"
                  aria-label="历史对话"
                  aria-expanded={sidebarOpen}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                    <path
                      fillRule="evenodd"
                      d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm.75-13a.75.75 0 0 0-1.5 0v5c0 .414.336.75.75.75h4a.75.75 0 0 0 0-1.5h-3.25V5Z"
                      clipRule="evenodd"
                    />
                  </svg>
                  <span>历史</span>
                </button>
                {showHistoryHint && !sidebarOpen && (
                  <div className="absolute left-0 top-full z-20 mt-2 w-48 rounded-lg border border-blue-200 bg-white px-3 py-2 text-left shadow-lg dark:border-blue-800 dark:bg-slate-900">
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      点这里打开<strong className="font-semibold text-slate-800 dark:text-slate-100">历史对话</strong>
                    </p>
                    <button
                      type="button"
                      onClick={dismissHistoryHint}
                      className="mt-1.5 text-[11px] font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400"
                    >
                      知道了
                    </button>
                  </div>
                )}
              </div>

              <BrandMark />
              <h1 className="min-w-0 truncate text-sm font-semibold text-slate-800 dark:text-slate-100 sm:text-base">
                <span className="sm:hidden">会诊助手</span>
                <span className="hidden sm:inline">麻醉科会诊助手</span>
              </h1>

              <button
                type="button"
                onClick={handleNewChat}
                disabled={messages.length === 0 && !isStreaming}
                className="ml-0.5 flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 active:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800 sm:ml-1 sm:px-2.5"
                title="新建对话"
                aria-label="新建对话"
              >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                  <path d="M5.433 13.917l1.262-3.155A4 4 0 017.58 9.42l6.92-6.918a2.121 2.121 0 013 3l-6.92 6.918c-.383.383-.84.685-1.343.886l-3.154 1.262a.5.5 0 01-.65-.65z" />
                  <path d="M3.5 5.75c0-.69.56-1.25 1.25-1.25H10A.75.75 0 0010 3H4.75A2.75 2.75 0 002 5.75v9.5A2.75 2.75 0 004.75 18h9.5A2.75 2.75 0 0017 15.25V10a.75.75 0 00-1.5 0v5.25c0 .69-.56 1.25-1.25 1.25h-9.5c-.69 0-1.25-.56-1.25-1.25v-9.5z" />
                </svg>
                <span className="hidden md:inline">新对话</span>
              </button>

              {messages.length > 0 && (
                <div className="ml-0.5 hidden items-center gap-1 sm:flex">
                  <button
                    type="button"
                    onClick={handleExportMarkdown}
                    disabled={isStreaming}
                    className="flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800"
                    title="导出整段对话为 Markdown"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                      <path d="M10.75 2.75a.75.75 0 0 0-1.5 0v8.69L6.3 8.49a.75.75 0 0 0-1.1 1.02l4.25 4.5a.75.75 0 0 0 1.1 0l4.25-4.5a.75.75 0 0 0-1.1-1.02l-2.95 3.12V2.75Z" />
                      <path d="M3.5 12.75a.75.75 0 0 0-1.5 0v2.5A2.75 2.75 0 0 0 4.75 18h10.5A2.75 2.75 0 0 0 18 15.25v-2.5a.75.75 0 0 0-1.5 0v2.5c0 .69-.56 1.25-1.25 1.25H4.75c-.69 0-1.25-.56-1.25-1.25v-2.5Z" />
                    </svg>
                    <span className="hidden lg:inline">导出MD</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportPrint}
                    disabled={isStreaming}
                    className="flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800"
                    title="打印 / 另存为 PDF"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                      <path fillRule="evenodd" d="M5 2.75C5 1.784 5.784 1 6.75 1h6.5c.966 0 1.75.784 1.75 1.75v3.552c.377.046.75.12 1.116.223A2.25 2.25 0 0 1 18 8.75v4.5A2.25 2.25 0 0 1 15.75 15.5h-.25v1.75A1.75 1.75 0 0 1 13.75 19h-7.5A1.75 1.75 0 0 1 4.5 17.25V15.5h-.25A2.25 2.25 0 0 1 2 13.25v-4.5A2.25 2.25 0 0 1 3.884 6.525c.366-.103.74-.177 1.116-.223V2.75ZM6.5 4h7V2.75a.25.25 0 0 0-.25-.25h-6.5a.25.25 0 0 0-.25.25V4ZM5.75 14h8.5v3.25a.25.25 0 0 1-.25.25h-8a.25.25 0 0 1-.25-.25V14Z" clipRule="evenodd" />
                    </svg>
                    <span className="hidden lg:inline">打印</span>
                  </button>
                </div>
              )}
            </div>

            <div className="hidden shrink-0 md:block">
              <ModeToggle mode={mode} onChange={handleModeChange} />
            </div>

            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
              <LiteratureSelector
                config={litConfig}
                onChange={(cfg) => {
                  setLitConfig(cfg);
                  try {
                    const s = loadSettings();
                    saveSettings({
                      ...s,
                      metasoScopes: normalizeMetasoScopes(cfg.metasoScopes),
                    });
                  } catch {
                    /* ignore */
                  }
                }}
              />
              <button
                type="button"
                onClick={toggleDarkMode}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                title={darkMode ? '浅色模式' : '深色模式'}
              >
                {darkMode ? (
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4.5 w-4.5">
                    <path d="M10 2a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0v-1.5A.75.75 0 0 1 10 2ZM10 15a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0v-1.5A.75.75 0 0 1 10 15ZM10 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM15.657 5.404a.75.75 0 1 0-1.06-1.06l-1.061 1.06a.75.75 0 0 0 1.06 1.06l1.06-1.06ZM6.464 14.596a.75.75 0 1 0-1.06-1.06l-1.06 1.06a.75.75 0 0 0 1.06 1.06l1.06-1.06ZM18 10a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1 0-1.5h1.5A.75.75 0 0 1 18 10ZM5 10a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1 0-1.5h1.5A.75.75 0 0 1 5 10ZM14.596 15.657a.75.75 0 0 0 1.06-1.06l-1.06-1.061a.75.75 0 1 0-1.06 1.06l1.06 1.06ZM5.404 6.464a.75.75 0 0 0 1.06-1.06l-1.06-1.06a.75.75 0 1 0-1.06 1.06l1.06 1.06Z" />
                  </svg>
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4.5 w-4.5">
                    <path fillRule="evenodd" d="M7.455 2.004a.75.75 0 0 1 .26.77 7 7 0 0 0 9.958 7.967.75.75 0 0 1 1.067.853A8.5 8.5 0 1 1 6.647 1.921a.75.75 0 0 1 .808.083Z" clipRule="evenodd" />
                  </svg>
                )}
              </button>
              <a
                href="/settings"
                onClick={(e) => {
                  // 避免 App Router 软导航偶发无响应：强制进入设置页
                  e.preventDefault();
                  window.location.assign('/settings');
                }}
                className="relative z-20 flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 sm:gap-1.5 sm:px-2.5"
                title="打开设置（API / 联网 / 复核）"
                aria-label="设置"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  className="pointer-events-none h-4 w-4 shrink-0"
                  aria-hidden
                >
                  <path
                    fillRule="evenodd"
                    d="M8.34 1.804A1 1 0 0 1 9.32 1h1.36a1 1 0 0 1 .98.804l.295 1.473c.497.2.966.46 1.397.772l1.424-.467a1 1 0 0 1 1.164.49l.68 1.178a1 1 0 0 1-.184 1.215l-1.13 1.005a6.025 6.025 0 0 1 0 1.06l1.13 1.005a1 1 0 0 1 .183 1.215l-.68 1.178a1 1 0 0 1-1.163.49l-1.424-.467a5.954 5.954 0 0 1-1.398.772l-.294 1.473A1 1 0 0 1 10.68 19H9.32a1 1 0 0 1-.98-.804l-.295-1.473a5.954 5.954 0 0 1-1.397-.772l-1.424.467a1 1 0 0 1-1.164-.49l-.68-1.178a1 1 0 0 1 .184-1.215l1.13-1.005a6.024 6.024 0 0 1 0-1.06l-1.13-1.005a1 1 0 0 1-.184-1.215l.68-1.178a1 1 0 0 1 1.164-.49l1.424.467c.431-.312.9-.572 1.397-.772l.295-1.473ZM10 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"
                    clipRule="evenodd"
                  />
                </svg>
                <span>设置</span>
              </a>
            </div>
          </div>

          {/* 手机/窄屏：模式切换 + 导出操作 */}
          <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-2.5 py-1.5 dark:border-slate-800 md:hidden">
            <ModeToggle mode={mode} onChange={handleModeChange} compact />
            {messages.length > 0 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleExportMarkdown}
                  disabled={isStreaming}
                  className="flex h-7 items-center gap-1 rounded-lg border border-slate-200 px-2 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800"
                  title="导出 Markdown"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
                    <path d="M10.75 2.75a.75.75 0 0 0-1.5 0v8.69L6.3 8.49a.75.75 0 0 0-1.1 1.02l4.25 4.5a.75.75 0 0 0 1.1 0l4.25-4.5a.75.75 0 0 0-1.1-1.02l-2.95 3.12V2.75Z" />
                    <path d="M3.5 12.75a.75.75 0 0 0-1.5 0v2.5A2.75 2.75 0 0 0 4.75 18h10.5A2.75 2.75 0 0 0 18 15.25v-2.5a.75.75 0 0 0-1.5 0v2.5c0 .69-.56 1.25-1.25 1.25H4.75c-.69 0-1.25-.56-1.25-1.25v-2.5Z" />
                  </svg>
                  导出
                </button>
                <button
                  type="button"
                  onClick={handleExportPrint}
                  disabled={isStreaming}
                  className="flex h-7 items-center gap-1 rounded-lg border border-slate-200 px-2 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800"
                  title="打印 / 另存为 PDF"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
                    <path fillRule="evenodd" d="M5 2.75C5 1.784 5.784 1 6.75 1h6.5c.966 0 1.75.784 1.75 1.75v3.552c.377.046.75.12 1.116.223A2.25 2.25 0 0 1 18 8.75v4.5A2.25 2.25 0 0 1 15.75 15.5h-.25v1.75A1.75 1.75 0 0 1 13.75 19h-7.5A1.75 1.75 0 0 1 4.5 17.25V15.5h-.25A2.25 2.25 0 0 1 2 13.25v-4.5A2.25 2.25 0 0 1 3.884 6.525c.366-.103.74-.177 1.116-.223V2.75ZM6.5 4h7V2.75a.25.25 0 0 0-.25-.25h-6.5a.25.25 0 0 0-.25.25V4ZM5.75 14h8.5v3.25a.25.25 0 0 1-.25.25h-8a.25.25 0 0 1-.25-.25V14Z" clipRule="evenodd" />
                  </svg>
                  打印
                </button>
              </div>
            )}
          </div>
        </header>

        <AgentWorkflowBar steps={workflowSteps} visible={workflowVisible} />

        {messages.length === 0 ? (
          <WelcomeCard
            mode={mode}
            onStartConsult={handleStartConsult}
            onStartChat={handleStartChat}
            onUseSample={handleUseSample}
          />
        ) : (
          <div ref={chatContainerRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-4 sm:py-4">
            <div className="mx-auto max-w-3xl space-y-4">
              {messages.map((msg) => (
                <ChatMessage
                  key={msg.id}
                  message={msg}
                  isStreaming={isStreaming && msg.id === assistantMsgRef.current?.id}
                  mode={mode}
                  onEdit={handleEditMessage}
                  onRegenerate={handleRegenerate}
                />
              ))}
              <div ref={messagesEndRef} />
            </div>
          </div>
        )}

        <div className="border-t border-slate-200 bg-white px-3 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-slate-700 dark:bg-slate-900 sm:px-4 sm:py-3">
          <div className="mx-auto max-w-3xl">
            {mode === 'consultation' && (
              <PatientForm value={patientForm} onChange={setPatientForm} disabled={isStreaming} />
            )}
            {isStreaming && (
              <div className="mb-2 flex justify-center">
                <button
                  type="button"
                  onClick={handleStop}
                  className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-100 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-900/50"
                >
                  <span className="h-2 w-2 rounded-sm bg-red-500" />
                  停止生成
                </button>
              </div>
            )}
            <ChatInput
              onSend={handleSend}
              disabled={isStreaming}
              placeholder={inputPlaceholder}
              editingContent={editingContent}
              seedContent={seedContent}
              onSeedConsumed={() => setSeedContent(null)}
              extractOptions={{
                apiUrl: activeProvider?.apiUrl,
                apiKey: activeProvider?.apiKey,
                model: VISION_MODEL,
              }}
            />
          </div>
        </div>
      </div>

      {errorMsg && <ErrorToast message={errorMsg} onDismiss={() => setErrorMsg(null)} />}
    </div>
  );
}
