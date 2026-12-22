'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import ChatMessage from '@/components/ChatMessage';
import ChatInput from '@/components/ChatInput';
import WorkspaceHeader from '@/components/WorkspaceHeader';
import WorkspaceWelcome, { WorkspaceIntro } from '@/components/WorkspaceWelcome';
import RetrievalReport from '@/components/RetrievalReport';
import { useWorkspaceViewport } from '@/components/useWorkspaceViewport';
import type { DraftAttachment } from '@/components/ChatInput';
import './workspace.css';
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
import { ChatMessage as ChatMessageType, ChatMode, Conversation, LiteratureConfig, MessageImage } from '@/lib/types';
import { loadSettings, saveSettings, getActiveProvider, getDeepSeekToolKey, subscribeSettings, getDefaultSettings } from '@/lib/settings';
import { VISION_MODEL } from '@/lib/constants';
import { runReply } from '@/lib/reply-workflow';
import { auditEvidence, evidenceReviewer } from '@/lib/evidence-audit';
import { detectSensitiveWord } from '@/lib/sensitive-filter';
import {
  loadHistory,
  type HistorySnapshot,
  saveConversation,
  restoreConversations,
  deleteConversations,
  clearAllConversations,
  createConversation,
  generateTitle,
  getActiveConversationId,
  setActiveConversationId,
} from '@/lib/history';
import type { AppSettings } from '@/lib/types';
import {
  buildConversationMarkdown,
  defaultExportFilename,
  downloadTextFile,
  openConversationPrintView,
} from '@/lib/export-conversation';
import { normalizeMetasoScopes } from '@/lib/metaso-search';
import { loadLiteratureConfig, normalizeLiteratureConfig, saveLiteratureConfig } from '@/lib/literature-config';
import { interruptMessages } from '@/lib/message-state';
import { ownsGeneration, sameSnapshot, turnHistory, type SavedSnapshot } from '@/lib/chat-session';

const DEFAULT_LIT_CONFIG = normalizeLiteratureConfig(null);
type Draft = { text: string; files: DraftAttachment[] };
type StoredDraft = Draft & { conversation: Conversation };
type Deleted = { items: Conversation[]; drafts: StoredDraft[] };
const EMPTY_DRAFT: Draft = { text: '', files: [] };

// --- Error Toast ---

function ErrorToast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDismiss, 8000);
    return () => clearTimeout(t);
  }, [onDismiss]);

  return (
    <div role="alert" className="fixed bottom-20 left-1/2 z-50 w-[min(92vw,25rem)] -translate-x-1/2">
      <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 shadow-lg dark:border-red-800 dark:bg-red-900/50">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-500">
          <path fillRule="evenodd" d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-8-5a.75.75 0 0 1 .75.75v4.5a.75.75 0 0 1-1.5 0v-4.5A.75.75 0 0 1 10 5Zm0 10a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" clipRule="evenodd" />
        </svg>
        <p className="max-w-sm text-sm text-red-700 dark:text-red-300">{message}</p>
        <button type="button" aria-label="关闭提示" onClick={onDismiss} className="ml-auto flex min-h-9 min-w-9 items-center justify-center text-red-500 hover:text-red-600 dark:hover:text-red-300">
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
  const [workflowRun, setWorkflowRun] = useState(0);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [patientForm, setPatientForm] = useState<PatientFormData>(EMPTY_PATIENT_FORM);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  useWorkspaceViewport();
  const [formOpen, setFormOpen] = useState(false);
  const [showJump, setShowJump] = useState(false);
  const [initialDraft, setInitialDraft] = useState<Draft>(EMPTY_DRAFT);
  const [drafts, setDrafts] = useState<StoredDraft[]>([]);
  const [deleted, setDeleted] = useState<Deleted | null>(null);
  const draftRef = useRef<Draft>({ ...EMPTY_DRAFT });
  const pendingRef = useRef(false);
  const parentRef = useRef<string | undefined>(undefined);
  const [parentId, setParentId] = useState<string>();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; content: string } | null>(null);
  const [inputRevision, setInputRevision] = useState(0);
  const [historyWarning, setHistoryWarning] = useState<string | null>(null);
  const [seedContent, setSeedContent] = useState<string | null>(null);

  const chatContainerRef = useRef<HTMLDivElement>(null);
  const assistantMsgRef = useRef<ChatMessageType | null>(null);
  const autoScrollRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const auditRef = useRef<AbortController | null>(null);
  const [auditId, setAuditId] = useState<string>();
  const [auditStep, setAuditStep] = useState<WorkflowStepState>({ id: 'factcheck', status: 'active' });
  /** 当前进行中的生成所属对话；防止极端竞态把流式结果写进别的会话 */
  const streamingConvIdRef = useRef<string | null>(null);
  const activeConvIdRef = useRef<string | null>(null);
  const messagesRef = useRef<ChatMessageType[]>([]);
  const modeRef = useRef<ChatMode>(mode);
  const patientFormRef = useRef<PatientFormData>(patientForm);
  const conversationsRef = useRef<Conversation[]>([]);

  const workflowTimerRef = useRef<number | undefined>(undefined);
  const lastSavedRef = useRef<SavedSnapshot | null>(null);

  const showHistory = useCallback(({ conversations: list, warning }: HistorySnapshot) => {
    conversationsRef.current = list;
    setConversations(list);
    setHistoryWarning(warning);
  }, []);

  // 同一份快照仅落盘一次。历史侧栏的刷新不改变此回调的引用。
  const saveCurrentConversation = useCallback((
    msgs: ChatMessageType[], id: string | null, chatMode: ChatMode, form: PatientFormData
  ) => {
    if (!id || !msgs.length) return;
    const next = { id, messages: msgs, mode: chatMode, form };
    if (sameSnapshot(lastSavedRef.current, next)) return;
    const existing = conversationsRef.current.find((c) => c.id === id);
    const snapshot = saveConversation({
      id, title: (parentRef.current ? '新版 · ' : '') + generateTitle(msgs),
      versionOf: parentRef.current, mode: chatMode, messages: msgs, patientForm: { ...form },
      createdAt: existing?.createdAt ?? Date.now(), updatedAt: Date.now(),
    });
    lastSavedRef.current = next;
    showHistory(snapshot);
  }, [showHistory]);

  const saveLatest = useCallback(() => {
    saveCurrentConversation(messagesRef.current, activeConvIdRef.current, modeRef.current, patientFormRef.current);
  }, [saveCurrentConversation]);

  const cancelAudit = useCallback(() => {
    auditRef.current?.abort();
    auditRef.current = null;
    setAuditId(undefined);
  }, []);

  const cancelRun = useCallback(() => {
    cancelAudit();
    const controller = abortRef.current;
    abortRef.current = null;
    streamingConvIdRef.current = null;
    window.clearTimeout(workflowTimerRef.current);
    controller?.abort();
    setIsStreaming(false);
    setWorkflowVisible(false);
  }, [cancelAudit]);

  const stopCurrent = useCallback((stopped = false) => {
    cancelAudit();
    if (abortRef.current) {
      cancelRun();
      const next = interruptMessages(messagesRef.current, stopped);
      messagesRef.current = next;
      assistantMsgRef.current = null;
      setMessages(next);
    }
    saveLatest();
  }, [cancelAudit, cancelRun, saveLatest]);

  const resetDraft = useCallback((draft: Draft = EMPTY_DRAFT) => {
    const next = { text: draft.text, files: draft.files };
    draftRef.current = { ...next };
    pendingRef.current = false;
    setInitialDraft(next);
    setEditing(null);
    setSeedContent(null);
    setInputRevision((n) => n + 1);
  }, []);

  const openConversation = useCallback((conv: Conversation | null, restoring = false, draft?: Draft) => {
    const id = conv?.id ?? null;
    const form = conv?.patientForm ? { ...EMPTY_PATIENT_FORM, ...conv.patientForm } : EMPTY_PATIENT_FORM;
    const msgs = interruptMessages(conv?.messages ?? []);
    const nextMode = conv?.mode ?? modeRef.current;
    // 仅打开历史不应改写更新时间；中断标记发生变化时允许保存一次。
    lastSavedRef.current = conv
      ? { id: conv.id, messages: conv.messages, form, mode: nextMode }
      : null;
    activeConvIdRef.current = id;
    messagesRef.current = msgs;
    patientFormRef.current = form;
    modeRef.current = nextMode;
    assistantMsgRef.current = null;
    autoScrollRef.current = true;
    window.clearTimeout(workflowTimerRef.current);
    setActiveConvId(id);
    setMessages(msgs);
    setMode(nextMode);
    setPatientForm(form);
    resetDraft(draft);
    parentRef.current = conv?.versionOf;
    setParentId(conv?.versionOf);
    setFormOpen(false);
    setShowJump(false);
    setWorkflowVisible(false);
    setSidebarOpen(false);
    setErrorMsg(!restoring && !setActiveConversationId(msgs.length ? id : null)
      ? '无法记住当前会话，刷新后请从历史中打开。' : null);
  }, [resetDraft]);

  useEffect(() => {
    const readPreferences = () => {
      const s = loadSettings();
      setSettings(s);
      try {
        setLitConfig(loadLiteratureConfig(s === getDefaultSettings() ? undefined : s.metasoScopes));
      } catch {
        setLitConfig(normalizeLiteratureConfig(null, s.metasoScopes));
        setErrorMsg('无法读取联网设置，请在发送前确认检索来源。');
      }
    };
    readPreferences();
    const snapshot = loadHistory();
    showHistory(snapshot);
    const resumeId = getActiveConversationId();
    const resume = snapshot.conversations.find((c) => c.id === resumeId);
    if (resume?.messages.length) openConversation(resume, true);
    try {
      const stored = localStorage.getItem('theme');
      setDarkMode(stored === 'dark' || (stored !== 'light' && matchMedia('(prefers-color-scheme:dark)').matches));
    } catch { /* 本地存储不可用时仍可使用本页 */ }
    const unsubscribe = subscribeSettings(readPreferences);
    const onLeave = () => stopCurrent();
    window.addEventListener('pageshow', readPreferences);
    window.addEventListener('pagehide', onLeave);
    window.addEventListener('beforeunload', saveLatest);
    return () => {
      unsubscribe();
      window.removeEventListener('pageshow', readPreferences);
      window.removeEventListener('pagehide', onLeave);
      window.removeEventListener('beforeunload', saveLatest);
      stopCurrent();
      window.clearTimeout(workflowTimerRef.current);
    };
  }, [openConversation, saveLatest, showHistory, stopCurrent]);

  useEffect(() => {
    if (!deleted) return;
    const timer = window.setTimeout(() => setDeleted(null), 12000);
    return () => window.clearTimeout(timer);
  }, [deleted]);

  useEffect(() => {
    const protectDrafts = (event: BeforeUnloadEvent) => {
      if (!pendingRef.current && !drafts.length && !draftRef.current.text.trim() &&
          !draftRef.current.files.length && !editing &&
          (messagesRef.current.length || !formatPatientForm(patientFormRef.current))) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', protectDrafts);
    return () => window.removeEventListener('beforeunload', protectDrafts);
  }, [drafts, editing]);

  const updateLiterature = useCallback((cfg: LiteratureConfig) => {
    setLitConfig(cfg);
    try {
      saveLiteratureConfig(cfg);
      const scopes = normalizeMetasoScopes(cfg.metasoScopes);
      if (scopes.join() !== settings?.metasoScopes?.join()) {
        saveSettings({ ...loadSettings(), metasoScopes: scopes });
      }
    } catch {
      setErrorMsg('联网设置未能保存，刷新后请重新确认检索来源。');
    }
  }, [settings?.metasoScopes]);

  const patientInfoText = formatPatientForm(patientForm);
  const hasMessages = messages.length > 0;

  useEffect(() => {
    const el = chatContainerRef.current;
    if (!el) return;
    const handleScroll = () => {
      const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      autoScrollRef.current = atBottom;
      setShowJump(!atBottom);
    };
    const observer = new ResizeObserver(() => {
      if (autoScrollRef.current) el.scrollTop = el.scrollHeight;
      handleScroll();
    });
    observer.observe(el);
    el.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', handleScroll);
    };
  }, [hasMessages]);

  useEffect(() => {
    const el = chatContainerRef.current;
    if (el && autoScrollRef.current) {
      el.scrollTop = el.scrollHeight;
      setShowJump(false);
    }
  }, [messages]);

  const toggleDarkMode = useCallback(() => {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('theme', next ? 'dark' : 'light');
    } catch {
      setErrorMsg('无法保存主题设置。');
    }
  }, [darkMode]);

  // 草稿含原图，只保存在当前页面，不写入本地历史或发送给其他会话。
  const leaveConversation = () => {
    if ((pendingRef.current || editing) && !window.confirm('当前编辑、录音或未完成的附件将被取消，是否切换对话？')) return false;
    stopCurrent();
    const id = activeConvIdRef.current;
    const draft = draftRef.current;
    const active = conversationsRef.current.find((c) => c.id === id);
    const save = draft.text.trim() || draft.files.length || (!active && formatPatientForm(patientFormRef.current));
    const base = active ?? createConversation(modeRef.current);
    const conversation = {
      ...base, id: id ?? base.id, patientForm: patientFormRef.current, mode: modeRef.current,
      title: active?.title ?? '未发送的对话', updatedAt: Date.now(),
    };
    setDrafts((prev) => {
      const other = prev.filter((d) => d.conversation.id !== conversation.id);
      return save ? [{ ...draft, conversation }, ...other] : other;
    });
    return true;
  };

  const handleNewChat = () => {
    if (leaveConversation()) openConversation(null);
  };

  const handleSelectConversation = (id: string) => {
    if (id === activeConvIdRef.current) { setSidebarOpen(false); return; }
    const draft = drafts.find((d) => d.conversation.id === id);
    const conv = conversationsRef.current.find((c) => c.id === id) ?? draft?.conversation;
    if (!conv || !leaveConversation()) return;
    setDrafts((prev) => prev.filter((d) => d.conversation.id !== id));
    openConversation(conv, false, draft);
  };

  const sidebarItems = [
    ...drafts.map(({ conversation: c }) => ({ ...c, title: '草稿 · ' + c.title })),
    ...conversations.filter((c) => !drafts.some((d) => d.conversation.id === c.id)),
  ];

  const removeHistory = (ids: string[], clear = false) => {
    const id = activeConvIdRef.current;
    const active = !!id && ids.includes(id);
    const items = conversationsRef.current.filter((c) => ids.includes(c.id)).map((c) =>
      c.id === id ? { ...c, messages: interruptMessages(messagesRef.current, true), patientForm: patientFormRef.current } : c);
    const removedDrafts = drafts.filter((d) => ids.includes(d.conversation.id));
    if ((active || clear) && (pendingRef.current || editing) &&
        !window.confirm('删除后无法恢复正在编辑或读取的内容，确定继续？')) return;
    if (active && (draftRef.current.text.trim() || draftRef.current.files.length || !messagesRef.current.length)) {
      const base = items.find((c) => c.id === id) ?? createConversation(modeRef.current);
      removedDrafts.push({ ...draftRef.current, conversation: { ...base, id, patientForm: patientFormRef.current } });
    }
    if (!(clear ? clearAllConversations() : deleteConversations(ids))) {
      setErrorMsg('删除失败，请检查本地存储后重试。');
      return;
    }
    if (active) {
      cancelRun();
      openConversation(null);
    }
    setDrafts((prev) => prev.filter((d) => !ids.includes(d.conversation.id)));
    setDeleted({ items, drafts: removedDrafts });
    showHistory(loadHistory(true));
  };

  const undoDelete = () => {
    if (!deleted) return;
    showHistory(restoreConversations(deleted.items));
    setDrafts((prev) => [...deleted.drafts, ...prev]);
    setDeleted(null);
    setSidebarOpen(true);
  };

  const handleModeChange = useCallback((next: ChatMode) => {
    if (abortRef.current) return;
    modeRef.current = next;
    setMode(next);
  }, []);

  const handleUseSample = (content: string) => {
    if ((draftRef.current.text.trim() || draftRef.current.files.length || pendingRef.current || patientInfoText) &&
        !window.confirm('示例会替换当前输入、附件和表单，是否继续？')) return;
    resetDraft();
    handleModeChange('consultation');
    patientFormRef.current = EMPTY_PATIENT_FORM;
    setPatientForm(EMPTY_PATIENT_FORM);
    setSeedContent(content);
  };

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

  const handleStop = useCallback(() => stopCurrent(true), [stopCurrent]);

  const handleAudit = useCallback(async (messageId: string) => {
    if (auditRef.current) {
      if (messageId === auditId) cancelAudit();
      return;
    }
    const target = messagesRef.current.find(m => m.id === messageId);
    if (abortRef.current || !settings || !target?.citations?.length || target.generation ||
        target.role !== 'assistant' || activeConvIdRef.current !== activeConvId) return;
    const controller = new AbortController();
    auditRef.current = controller;
    const progress = (detail: string) => {
      if (auditRef.current === controller && !controller.signal.aborted) {
        setAuditStep({ id: 'factcheck', status: 'active', detail });
      }
    };
    window.clearTimeout(workflowTimerRef.current);
    setWorkflowVisible(false);
    progress('正在重新读取引用文献');
    setAuditId(messageId);
    try {
      const result = await auditEvidence(target, evidenceReviewer(settings, controller.signal), controller.signal,
        undefined, progress);
      if (auditRef.current !== controller || controller.signal.aborted || activeConvIdRef.current !== activeConvId) return;
      const next = messagesRef.current.map(m => m.id === messageId && m.content === target.content
        ? { ...m, citations: result.citations, evidenceChecks: result.evidenceChecks, evidenceNotices: result.evidenceNotices }
        : m);
      messagesRef.current = next;
      setMessages(next);
      saveLatest();
    } catch {
      if (!controller.signal.aborted) setErrorMsg('引用核对未完成，已保留原记录。');
    } finally {
      if (auditRef.current === controller) cancelAudit();
    }
  }, [activeConvId, auditId, cancelAudit, saveLatest, settings]);

  const handleEditMessage = useCallback((msgId: string) => {
    if (abortRef.current) return;
    const edited = messagesRef.current.find((m) => m.id === msgId && m.role === 'user');
    if (!edited) return;
    if (editing) return;
    if (pendingRef.current) { setErrorMsg('请先处理录音或未完成的附件。'); return; }
    // 编辑使用独立输入区，取消后恢复本轮未发送的草稿。
    setEditing({ id: msgId, content: edited.content });
    setInputRevision((n) => n + 1);
  }, [editing]);

  const handleSend = useCallback(
    async (
      userContent: string,
      sendOptions?: { images?: MessageImage[]; historyOverride?: ChatMessageType[]; resume?: ChatMessageType }
    ) => {
      if (isStreaming || abortRef.current || !settings || activeConvIdRef.current !== activeConvId) return;
      if (!userContent.trim() && !(sendOptions?.images?.length)) return;

      const sensitiveHit = detectSensitiveWord(userContent);
      if (sensitiveHit) {
        setErrorMsg('您的输入包含敏感词汇，请重新提问。');
        return;
      }

      const resume = sendOptions?.resume;
      const history = turnHistory(messages, editing?.id, sendOptions?.historyOverride, resume);
      if (!history) return;
      const { baseHistory, originalUser } = history;
      const fork = Boolean(activeConvId && !resume && (editing || sendOptions?.historyOverride));
      if (fork && !window.confirm('将从这条消息创建新版本。原对话和后续消息都会保留，是否继续？')) return;
      cancelAudit();
      if (fork) {
        saveLatest();
        parentRef.current = activeConvId!;
        setParentId(activeConvId!);
        const original = conversationsRef.current.find((c) => c.id === activeConvId);
        if (original && (draftRef.current.text.trim() || draftRef.current.files.length)) {
          const saved = { ...draftRef.current, conversation: original };
          setDrafts((prev) => [saved, ...prev.filter((d) => d.conversation.id !== original.id)]);
        }
      }
      if (!resume) resetDraft();
      setErrorMsg(null);
      window.clearTimeout(workflowTimerRef.current);

      let convId = activeConvId;
      if (fork || !convId) {
        const newConv = createConversation(mode);
        convId = newConv.id;
        setActiveConvId(convId);
      }

      const images = originalUser?.images ?? sendOptions?.images;
      const userMsg: ChatMessageType = originalUser ?? {
        id: Date.now().toString(),
        role: 'user',
        content: userContent,
        images,
        timestamp: Date.now(),
      };
      const assistantMsg: ChatMessageType = {
        id: (Date.now() + 1).toString(), role: 'assistant', content: '', timestamp: Date.now(),
        ...resume, generation: 'streaming', generationError: undefined, factCheck: undefined,
      };

      assistantMsgRef.current = assistantMsg;
      autoScrollRef.current = true;
      const nextMessages = [...baseHistory, userMsg, assistantMsg];
      setMessages(nextMessages);
      messagesRef.current = nextMessages;
      setIsStreaming(true);
      streamingConvIdRef.current = convId;
      activeConvIdRef.current = convId;
      if (!setActiveConversationId(convId)) setErrorMsg('无法记住当前会话，刷新后请从历史中打开。');
      // 发送即落盘，避免生成中途离开页面丢会话
      saveCurrentConversation(nextMessages, convId, mode, patientForm);

      const controller = new AbortController();
      abortRef.current = controller;
      const { signal } = controller;

      // 同一会话也可能在旧请求退出前开始下一轮，必须同时校验请求身份。
      const ownsRun = () => ownsGeneration(
        controller, convId, abortRef.current, activeConvIdRef.current, streamingConvIdRef.current
      );
      const stillOnThisConv = () => ownsRun() && !signal.aborted;

      const patchAssistant = (next: ChatMessageType) => {
        if (!stillOnThisConv()) return;
        assistantMsgRef.current = next;
        const updated = messagesRef.current.map((m) => m.id === assistantMsg.id ? next : m);
        messagesRef.current = updated;
        setMessages(updated);
      };

      const endStream = () => {
        if (!ownsRun()) return;
        setIsStreaming(false);
        abortRef.current = null;
        streamingConvIdRef.current = null;
        saveLatest();
        workflowTimerRef.current = window.setTimeout(() => setWorkflowVisible(false), 1400);
      };

      const markStopped = () => {
        if (ownsRun()) stopCurrent();
      };

      try {
        await runReply({
          settings, config: litConfig, mode, history: baseHistory, user: userMsg,
          assistant: assistantMsg, continuing: Boolean(resume), signal,
          patientInfo: patientInfoText,
          clinicalContext: formatPatientForm({ ...patientForm, notes: '', age: '', sex: '', labs: '' }),
          onStart(search, check, scan, reuseLiterature) {
            if (!stillOnThisConv()) return;
            setWorkflowRun(n => n + 1);
            setWorkflowSteps(createInitialWorkflow(search, check, scan, reuseLiterature));
            setWorkflowVisible(true);
          },
          onStep(id, status, detail) {
            if (stillOnThisConv()) setWorkflowSteps((prev) => setWorkflowStep(prev, id, status, detail));
          },
          onMessage: patchAssistant,
        });
      } catch {
        if (!stillOnThisConv()) return;
        const current = assistantMsgRef.current;
        if (current?.generation === 'streaming') {
          patchAssistant({ ...current, generation: 'interrupted', generationError: '回复处理未完成，请重试。' });
        } else {
          setErrorMsg('后续处理未完成，已保留回答，请人工核对。');
        }
      } finally {
        if (signal.aborted) markStopped();
        else endStream();
      }
    },
    [
      isStreaming,
      settings,
      mode,
      litConfig,
      messages,
      activeConvId,
      editing,
      patientForm,
      saveCurrentConversation,
      cancelAudit,
      saveLatest,
      stopCurrent,
      resetDraft,
      patientInfoText,
    ]
  );

  const handleRegenerate = useCallback(
    (assistantMsgId: string, continuing = false) => {
      if (isStreaming || editing) return;
      if (pendingRef.current) { setErrorMsg('请先处理录音或未完成的附件。'); return; }
      const idx = messages.findIndex((m) => m.id === assistantMsgId);
      if (idx <= 0) return;
      let userIdx = idx - 1;
      while (userIdx >= 0 && messages[userIdx].role !== 'user') userIdx -= 1;
      if (userIdx < 0) return;
      const userMsg = messages[userIdx];
      void handleSend(userMsg.content, {
        images: userMsg.images,
        historyOverride: messages.slice(0, userIdx),
        resume: continuing ? messages[idx] : undefined,
      });
    },
    [isStreaming, messages, handleSend, editing]
  );

  // 持续出字时每 1.5 秒最多写一次，不随每个 token 重置计时器。
  useEffect(() => {
    if (!isStreaming || !activeConvId) return;
    const controller = abortRef.current;
    const timer = window.setInterval(() => {
      if (controller && abortRef.current === controller && activeConvIdRef.current === activeConvId) saveLatest();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [isStreaming, activeConvId, saveLatest]);

  useEffect(() => {
    if (!isStreaming && activeConvId && activeConvIdRef.current === activeConvId && !abortRef.current) {
      saveCurrentConversation(messages, activeConvId, mode, patientForm);
    }
  }, [isStreaming, messages, activeConvId, mode, patientForm, saveCurrentConversation]);

  const inputPlaceholder = workflowVisible && isStreaming
    ? '正在处理，请稍候…'
    : isStreaming
      ? '正在生成回复...'
      : mode === 'consultation'
        ? (hasMessages ? '补充病例或继续提问…' : '粘贴脱敏病例，或输入会诊问题…')
        : '输入麻醉问题…';

  const activeProvider = settings ? getActiveProvider(settings) : undefined;

  return (
    <div className="chat-workspace flex overflow-hidden">
      <Sidebar
        open={sidebarOpen}
        conversations={sidebarItems}
        activeId={activeConvId}
        onSelect={handleSelectConversation}
        onNew={handleNewChat}
        onDelete={removeHistory}
        onClearAll={() => removeHistory(sidebarItems.map((c) => c.id), true)}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="workspace-main flex min-w-0 flex-1 flex-col bg-slate-50 dark:bg-slate-950" data-landing={!hasMessages || undefined}>
        <WorkspaceHeader
          sidebarOpen={sidebarOpen} toggleSidebar={() => setSidebarOpen((open) => !open)}
          newChat={handleNewChat} mode={mode} changeMode={handleModeChange}
          dark={darkMode} toggleTheme={toggleDarkMode}
          streaming={isStreaming} hasMessages={hasMessages}
          exportText={handleExportMarkdown} print={handleExportPrint}
        />
        {parentId && conversations.some((c) => c.id === parentId) && (
          <div className="flex shrink-0 items-center justify-center gap-3 bg-blue-50 px-3 text-xs text-blue-800 dark:bg-blue-950 dark:text-blue-200">
            <span>当前为新版本</span>
            <button type="button" className="min-h-10 px-2 font-medium underline underline-offset-2" onClick={() => handleSelectConversation(parentId)}>返回原对话</button>
          </div>
        )}

        <AgentWorkflowBar key={auditId ? 'audit-' + auditId : 'reply-' + workflowRun}
          steps={auditId ? [auditStep] : workflowSteps} visible={workflowVisible || !!auditId}
          running={isStreaming || !!auditId} />
        {historyWarning && (
          <div role="alert" className="flex items-center justify-center gap-3 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-100">
            <span>{historyWarning}</span>
            <button type="button" className="shrink-0 font-semibold underline" onClick={() => showHistory(loadHistory(true))}>
              重试保存
            </button>
          </div>
        )}

        {hasMessages && (
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div ref={chatContainerRef} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-3 py-4 sm:px-5 sm:py-6">
              <div className="workspace-column message-column space-y-6">
                {messages.map((msg, index) => (
                  <ChatMessage
                    key={msg.id}
                    message={msg}
                    auditing={msg.id === auditId}
                    onAudit={!isStreaming && (!auditId || auditId === msg.id) ? handleAudit : undefined}
                    isStreaming={isStreaming && msg.id === assistantMsgRef.current?.id}
                    mode={mode}
                    statusBar={msg.retrieval?.length && settings ? (
                      <RetrievalReport
                        key={activeConvId + '-' + msg.id} reports={msg.retrieval} config={litConfig}
                        settings={settings} disabled={isStreaming} messages={messages} index={index}
                        onUpdate={(retrieval) => {
                          if (activeConvId !== activeConvIdRef.current || abortRef.current) return;
                          const next = messagesRef.current.map((m) => m.id === msg.id ? { ...m, retrieval } : m);
                          messagesRef.current = next;
                          setMessages(next);
                          saveLatest();
                        }}
                      />
                    ) : undefined}
                    onEdit={isStreaming || editing ? undefined : handleEditMessage}
                    onRegenerate={isStreaming || editing ? undefined : handleRegenerate}
                    onContinue={!isStreaming && !editing && msg.id === messages.at(-1)?.id
                      ? (id) => handleRegenerate(id, true) : undefined}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        <div className={hasMessages ? 'composer' : 'workspace-welcome'}>
          <div className="workspace-column">
            {!hasMessages && <WorkspaceIntro mode={mode} />}
            <div className="entry-area">
              <ChatInput
                key={inputRevision}
                landing={!hasMessages}
                streaming={isStreaming}
                patientTool={(mode === 'consultation' || Boolean(patientInfoText)) && (
                  <PatientForm key={activeConvId ?? 'new'} open={formOpen} onOpenChange={setFormOpen}
                    value={patientForm} onChange={(form) => {
                      patientFormRef.current = form;
                      setPatientForm(form);
                    }} disabled={isStreaming} />
                )}
                jumpTool={showJump && (
                  <button type="button" aria-label="回到底部" title="回到底部" onClick={() => {
                    autoScrollRef.current = true;
                    const el = chatContainerRef.current;
                    if (el) el.scrollTop = el.scrollHeight;
                    setShowJump(false);
                  }} className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-xl px-2 text-sm font-medium text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-slate-800">
                    <svg aria-hidden viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M10 3v10m-4-4 4 4 4-4M4 17h12" />
                    </svg>
                    <span className="hidden sm:inline">回到底部</span>
                  </button>
                )}
                sourceTool={isStreaming ? (
                  <button type="button" onClick={handleStop}
                    className="ml-auto inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-medium text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950">
                    <span className="size-2.5 rounded-sm bg-current" />停止生成
                  </button>
                ) : (
                  <LiteratureSelector config={litConfig} onChange={updateLiterature} />
                )}
                fileInputId="chat-attachments"
                formPrompt={mode === 'consultation' && patientInfoText && !editing
                  ? [patientForm.surgery.trim(), patientForm.diagnosis.trim(), '请根据本次填写的患者资料给出会诊意见。'].filter(Boolean).join('，')
                  : undefined}
                initialDraft={editing ? undefined : initialDraft.text}
                initialDraftFiles={editing ? undefined : initialDraft.files}
                onDraftChange={(text) => { if (!editing) draftRef.current.text = text; }}
                onDraftFilesChange={(files) => { if (!editing) draftRef.current.files = files; }}
                onPendingChange={(pending) => { pendingRef.current = pending; }}
                onSend={handleSend}
                disabled={isStreaming || !settings}
                placeholder={inputPlaceholder}
                editingContent={editing?.content}
                onCancelEdit={() => resetDraft(draftRef.current)}
                seedContent={seedContent}
                onSeedConsumed={() => setSeedContent(null)}
                extractOptions={{
                  apiUrl: activeProvider?.apiUrl,
                  apiKey: activeProvider?.apiKey,
                  model: VISION_MODEL,
                }}
                asrOptions={{
                  apiKey: getDeepSeekToolKey(activeProvider),
                }}
              />
            </div>
            {!hasMessages && <WorkspaceWelcome onSample={handleUseSample} />}
            {!hasMessages && (
              <p className="welcome-privacy">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
                  <path d="M12 3 4 6v5c0 5 4 8.5 8 10 4-1.5 8-5 8-10V6zM8.5 11.5l2.5 2.6 4.7-5"/>
                </svg>
                请先移除患者身份信息，生成内容需由医师核对
              </p>
            )}
          </div>
        </div>
      </div>

      {deleted && (
        <div role="status" className="fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-sm items-center justify-between gap-2 rounded-2xl bg-slate-900 px-4 py-1 text-sm text-white shadow-lg dark:bg-slate-700">
          <span>已删除 {new Set([...deleted.items.map((c) => c.id), ...deleted.drafts.map((d) => d.conversation.id)]).size} 条对话</span>
          <button type="button" className="min-h-11 px-3 font-semibold text-blue-200" onClick={undoDelete}>撤销删除</button>
        </div>
      )}
      {errorMsg && <ErrorToast message={errorMsg} onDismiss={() => setErrorMsg(null)} />}
    </div>
  );
}
