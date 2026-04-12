'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import ChatMessage from '@/components/ChatMessage';
import ChatInput from '@/components/ChatInput';
import ModeToggle from '@/components/ModeToggle';
import LiteratureSelector from '@/components/LiteratureSelector';
import Sidebar from '@/components/Sidebar';
import { ChatMessage as ChatMessageType, ChatMode, Citation, Conversation, LiteratureConfig } from '@/lib/types';
import { loadSettings, getActiveProvider } from '@/lib/settings';
import { buildConsultationSystemPrompt } from '@/lib/skill-content';
import { FREE_CHAT_SYSTEM_PROMPT } from '@/lib/constants';
import { parseSSEStream } from '@/lib/stream-parser';
import { detectSensitiveWord } from '@/lib/sensitive-filter';
import { filterRelevantCitations, buildPubMedQuery } from '@/lib/relevance-filter';
import {
  listConversations,
  saveConversation,
  deleteConversations,
  createConversation,
  generateTitle,
} from '@/lib/history';
import type { AppSettings } from '@/lib/types';

// --- Welcome Card ---
/* PLACEHOLDER:WELCOME */

function WelcomeCard({ onStartConsult, onStartChat }: { onStartConsult: () => void; onStartChat: () => void }) {
  return (
    <div className="flex flex-1 items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-700 dark:bg-slate-900">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-blue-50 dark:bg-blue-900/30">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-8 w-8 text-blue-600 dark:text-blue-400">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
          </svg>
        </div>
        <h2 className="mb-2 text-xl font-semibold text-slate-800 dark:text-slate-100">麻醉科会诊助手</h2>
        <p className="mb-6 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          基于循证医学的麻醉科会诊意见生成工具。<br />
          在下方输入框输入患者信息或上传病历资料开始会诊，也可进行麻醉医学问答。
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <button onClick={onStartConsult} className="rounded-full border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-700 transition-colors hover:bg-blue-100 active:bg-blue-200 dark:border-blue-800 dark:bg-blue-900/30 dark:text-blue-400 dark:hover:bg-blue-900/50">会诊模式</button>
          <button onClick={onStartChat} className="rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 active:bg-slate-200 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700">问答模式</button>
          <a href="/settings" className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 active:bg-slate-200 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700">API 设置</a>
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

// --- Search indicator ---

function SearchIndicator({ sources }: { sources: string[] }) {
  return (
    <div className="flex items-center gap-2 border-b border-blue-100 bg-blue-50 px-4 py-2.5 text-sm text-blue-700 dark:border-blue-800 dark:bg-blue-900/30 dark:text-blue-300">
      <svg className="h-4 w-4 animate-spin" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
      </svg>
      正在检索医学文献（{sources.join(' + ')}），请稍候...
    </div>
  );
}

// --- Main ---
/* PLACEHOLDER:MAIN */

export default function Home() {
  const [messages, setMessages] = useState<ChatMessageType[]>([]);
  const [mode, setMode] = useState<ChatMode>('consultation');
  const [litConfig, setLitConfig] = useState<LiteratureConfig>({
    enabled: false,
    sources: ['metaso', 'pubmed'],
  });
  const [isStreaming, setIsStreaming] = useState(false);
  const [searchingLiterature, setSearchingLiterature] = useState(false);
  const [searchingSources, setSearchingSources] = useState<string[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const assistantMsgRef = useRef<ChatMessageType | null>(null);
  const autoScrollRef = useRef(true);

  useEffect(() => {
    setSettings(loadSettings());
    setConversations(listConversations());
    const stored = localStorage.getItem('theme');
    const isDark = stored === 'dark' || (stored !== 'light' && matchMedia('(prefers-color-scheme:dark)').matches);
    setDarkMode(isDark);
    // Load saved literature config
    try {
      const savedLitConfig = localStorage.getItem('litConfig');
      if (savedLitConfig) setLitConfig(JSON.parse(savedLitConfig));
    } catch { /* ignore */ }
  }, []);

  // Persist literature config
  useEffect(() => {
    localStorage.setItem('litConfig', JSON.stringify(litConfig));
  }, [litConfig]);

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

  /* PLACEHOLDER:HISTORY */
  const refreshHistory = useCallback(() => {
    setConversations(listConversations());
  }, []);

  const saveCurrentConversation = useCallback((msgs: ChatMessageType[], convId: string | null, chatMode: ChatMode) => {
    if (msgs.length === 0 || !convId) return;
    const existing = conversations.find((c) => c.id === convId);
    const conv: Conversation = {
      id: convId,
      title: generateTitle(msgs),
      mode: chatMode,
      messages: msgs,
      createdAt: existing?.createdAt || Date.now(),
      updatedAt: Date.now(),
    };
    saveConversation(conv);
    refreshHistory();
  }, [conversations, refreshHistory]);

  const handleNewChat = useCallback(() => {
    if (isStreaming) return;
    if (messages.length > 0 && activeConvId) {
      saveCurrentConversation(messages, activeConvId, mode);
    }
    setMessages([]);
    setActiveConvId(null);
    assistantMsgRef.current = null;
    setSidebarOpen(false);
  }, [isStreaming, messages, activeConvId, mode, saveCurrentConversation]);

  const handleSelectConversation = useCallback((id: string) => {
    if (isStreaming) return;
    if (messages.length > 0 && activeConvId) {
      saveCurrentConversation(messages, activeConvId, mode);
    }
    const conv = conversations.find((c) => c.id === id);
    if (!conv) return;
    setMessages(conv.messages);
    setMode(conv.mode);
    setActiveConvId(conv.id);
    assistantMsgRef.current = null;
    setSidebarOpen(false);
  }, [isStreaming, messages, activeConvId, mode, conversations, saveCurrentConversation]);

  const handleDeleteConversations = useCallback((ids: string[]) => {
    deleteConversations(ids);
    if (activeConvId && ids.includes(activeConvId)) {
      setMessages([]);
      setActiveConvId(null);
      assistantMsgRef.current = null;
    }
    refreshHistory();
  }, [activeConvId, refreshHistory]);

  const handleStartConsult = useCallback(() => { setMode('consultation'); }, []);
  const handleStartChat = useCallback(() => { setMode('freeChat'); }, []);

  const handleEditMessage = useCallback((msgId: string) => {
    if (isStreaming) return;
    const idx = messages.findIndex((m) => m.id === msgId);
    if (idx === -1) return;
    const editedMsg = messages[idx];
    setMessages(messages.slice(0, idx));
    setEditingContent(editedMsg.content);
  }, [isStreaming, messages]);

  /* PLACEHOLDER:SEARCH_HELPERS */

  // --- Search PubMed ---
  const searchPubMed = useCallback(async (query: string): Promise<Citation[]> => {
    try {
      const res = await fetch('/api/pubmed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, maxResults: 8 }),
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
      const msg = err instanceof Error ? err.message : '未知错误';
      console.warn('[PubMed] 搜索异常:', msg);
      setErrorMsg(`PubMed 文献检索出错: ${msg}`);
      return [];
    }
  }, []);

  // --- Search Metaso ---
  const searchMetaso = useCallback(async (query: string, multiQuery: boolean): Promise<{ content: string; citations: Citation[] }> => {
    try {
      const metasoKey = settings?.metasoApiKey || '';
      const fetchBody: Record<string, unknown> = { query, multiQuery };
      if (metasoKey) {
        fetchBody.apiKey = metasoKey;
      }
      const res = await fetch('/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fetchBody),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.warn('[Metaso] 搜索失败:', res.status, errText);
        setErrorMsg(`秘塔学术检索失败 (HTTP ${res.status})，将使用其他数据源`);
        return { content: '', citations: [] };
      }
      let content = '';
      const citations: Citation[] = [];
      await parseSSEStream(res, {
        onContent: (chunk) => { content += chunk; },
        onReasoning: () => {},
        onCitations: (newCitations) => {
          for (const c of newCitations) {
            if (!citations.some((e) => e.link === c.link)) {
              citations.push({ ...c, source: 'metaso' as const });
            }
          }
        },
        onDone: () => {},
        onError: () => {},
      });
      return { content, citations };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '未知错误';
      console.warn('[Metaso] 搜索异常:', msg);
      setErrorMsg(`秘塔学术检索出错: ${msg}`);
      return { content: '', citations: [] };
    }
  }, [settings?.metasoApiKey]);

  /* PLACEHOLDER:SEND_HANDLER */
  const handleSend = useCallback(
    async (userContent: string) => {
      if (isStreaming || !settings) return;
      if (!userContent.trim()) return;

      // Sensitive word detection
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

      const userMsg: ChatMessageType = { id: Date.now().toString(), role: 'user', content: userContent, timestamp: Date.now() };
      const assistantMsg: ChatMessageType = { id: (Date.now() + 1).toString(), role: 'assistant', content: '', timestamp: Date.now() };

      assistantMsgRef.current = assistantMsg;
      autoScrollRef.current = true;
      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setIsStreaming(true);

      let finalUserContent = userContent;
      let literatureCitations: Citation[] = [];

      // Step 1: Literature search
      const shouldSearch = mode === 'consultation' || litConfig.enabled;
      const activeSources = litConfig.sources;

      if (shouldSearch && activeSources.length > 0) {
        const sourceLabels = activeSources.map((s) => s === 'pubmed' ? 'PubMed' : '秘塔学术');
        setSearchingSources(sourceLabels);
        setSearchingLiterature(true);

        try {
          // Step 1a: Ask LLM to generate search strategy
          let metasoQueries: string[] = [];
          let pubmedQuery = '';
          let keyConcerns: string[] = [];
          try {
            const provider = settings ? getActiveProvider(settings) : null;
            const strategyBody: Record<string, unknown> = { userInput: userContent };
            if (provider && (provider.apiKey || provider.apiUrl || provider.model)) {
              if (provider.apiUrl) strategyBody.apiUrl = provider.apiUrl;
              if (provider.apiKey) strategyBody.apiKey = provider.apiKey;
              if (provider.model) strategyBody.model = provider.model;
            }
            const strategyRes = await fetch('/api/search-strategy', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(strategyBody),
            });
            if (strategyRes.ok) {
              const strategy = await strategyRes.json();
              metasoQueries = strategy.metaso_queries || [];
              pubmedQuery = strategy.pubmed_query || '';
              keyConcerns = strategy.key_concerns || [];
              console.log('[SearchStrategy] LLM生成检索策略:', { metasoQueries, pubmedQuery, keyConcerns });
            }
          } catch (err) {
            console.warn('[SearchStrategy] LLM检索策略生成失败，使用关键词回退:', err);
          }

          // Step 1b: Run literature searches with LLM strategy (or fallback)
          const searchPromises: Promise<{ content: string; citations: Citation[] }>[] = [];

          if (activeSources.includes('metaso')) {
            if (metasoQueries.length > 0) {
              // Use LLM-generated queries: search each query and merge results
              const metasoPromises = metasoQueries.map((q) => searchMetaso(q, false));
              searchPromises.push(
                Promise.allSettled(metasoPromises).then((results) => {
                  let content = '';
                  const citations: Citation[] = [];
                  for (const r of results) {
                    if (r.status === 'fulfilled') {
                      if (r.value.content) content += (content ? '\n\n---\n\n' : '') + r.value.content;
                      for (const c of r.value.citations) {
                        if (!citations.some((e) => e.link === c.link)) {
                          citations.push(c);
                        }
                      }
                    }
                  }
                  return { content, citations };
                })
              );
            } else {
              // Fallback: use original query with multi-query mode
              searchPromises.push(
                searchMetaso(userContent, mode === 'consultation')
              );
            }
          } else {
            searchPromises.push(Promise.resolve({ content: '', citations: [] }));
          }

          if (activeSources.includes('pubmed')) {
            // Use LLM-generated PubMed query, or fall back to keyword extraction
            const finalPubmedQuery = pubmedQuery || buildPubMedQuery(userContent);
            searchPromises.push(
              searchPubMed(finalPubmedQuery).then((citations) => ({
                content: '',
                citations,
              }))
            );
          } else {
            searchPromises.push(Promise.resolve({ content: '', citations: [] }));
          }

          const [metasoResult, pubmedResult] = await Promise.allSettled(searchPromises);

          // Collect Metaso results
          let metasoContent = '';
          if (metasoResult.status === 'fulfilled') {
            metasoContent = metasoResult.value.content;
            literatureCitations.push(...metasoResult.value.citations);
          }

          // Collect PubMed results
          if (pubmedResult.status === 'fulfilled') {
            literatureCitations.push(...pubmedResult.value.citations);
          }

          // Filter out irrelevant citations to improve answer quality
          // Append LLM key concerns to user input for better relevance matching
          const filterInput = keyConcerns.length > 0
            ? userContent + ' ' + keyConcerns.join(' ')
            : userContent;
          literatureCitations = filterRelevantCitations(literatureCitations, filterInput, 10);

          // Build enriched user content
          if (metasoContent || literatureCitations.length > 0) {
            const parts: string[] = [];

            if (metasoContent) {
              parts.push(`[秘塔学术检索结果]\n${metasoContent}`);
            }

            if (literatureCitations.length > 0) {
              const citationsText = literatureCitations.map((c, i) => {
                const srcTag = c.source === 'pubmed' ? '[PubMed]' : '[秘塔学术]';
                return `[${i + 1}] ${srcTag} ${c.title}${c.journal ? ' · ' + c.journal : ''} - ${c.link}`;
              }).join('\n');
              parts.push(`[参考文献]\n${citationsText}`);
            }

            parts.push(`[用户问题]\n${userContent}`);
            if (keyConcerns.length > 0) {
              parts.push(`[麻醉核心关注点]\n${keyConcerns.map((c, i) => `${i + 1}. ${c}`).join('\n')}`);
            }
            parts.push('请结合以上文献检索结果和参考文献，生成会诊意见或回答问题。引用文献时请标注来源编号。注意：只引用与患者病情和问题直接相关的文献，忽略不相关的文献。');

            finalUserContent = parts.join('\n\n');
          }
        } catch {
          setErrorMsg('文献检索出错，将不使用文献直接生成回复');
        }

        setSearchingLiterature(false);
        setSearchingSources([]);
      }

      // Step 2: Build messages
      const systemContent = mode === 'consultation' ? buildConsultationSystemPrompt() : FREE_CHAT_SYSTEM_PROMPT;
      const apiMessages: { role: string; content: string }[] = [{ role: 'system', content: systemContent }];
      const currentMessages = [...messages, userMsg];
      for (const m of currentMessages) {
        if (m.id === userMsg.id) {
          apiMessages.push({ role: 'user', content: finalUserContent });
        } else if (m.role !== 'system') {
          apiMessages.push({ role: m.role, content: m.content });
        }
      }

      // Step 3: Call chat API
      try {
        const provider = getActiveProvider(settings);
        const chatBody: Record<string, unknown> = { messages: apiMessages };
        // If user has configured any of apiUrl/apiKey/model, use their config
        // (even if wrong — let them see errors so they can fix it)
        if (provider && (provider.apiKey || provider.apiUrl || provider.model)) {
          if (provider.apiUrl) chatBody.apiUrl = provider.apiUrl;
          if (provider.apiKey) chatBody.apiKey = provider.apiKey;
          if (provider.model) chatBody.model = provider.model;
        }

        const chatRes = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(chatBody),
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
          assistantMsgRef.current = { ...assistantMsgRef.current!, content: `**错误**: ${friendlyMsg}` };
          setMessages((prev) => prev.map((m) => m.id === assistantMsg.id ? { ...assistantMsgRef.current! } : m));
          setIsStreaming(false);
          return;
        }

        await parseSSEStream(chatRes, {
          onContent: (chunk) => {
            assistantMsgRef.current = { ...assistantMsgRef.current!, content: assistantMsgRef.current!.content + chunk };
            setMessages((prev) => prev.map((m) => m.id === assistantMsg.id ? { ...assistantMsgRef.current! } : m));
          },
          onReasoning: (chunk) => {
            assistantMsgRef.current = { ...assistantMsgRef.current!, reasoning: (assistantMsgRef.current!.reasoning || '') + chunk };
            setMessages((prev) => prev.map((m) => m.id === assistantMsg.id ? { ...assistantMsgRef.current! } : m));
          },
          onDone: () => {
            if (literatureCitations.length > 0) {
              assistantMsgRef.current = { ...assistantMsgRef.current!, citations: literatureCitations };
              setMessages((prev) => prev.map((m) => m.id === assistantMsg.id ? { ...assistantMsgRef.current! } : m));
            }
            setIsStreaming(false);
          },
          onError: (error) => {
            let friendlyErr = error;
            if (error.includes('network') || error.includes('fetch')) {
              friendlyErr = '网络连接中断，请检查网络后重试';
            } else if (error.includes('timeout')) {
              friendlyErr = '请求超时，请稍后重试';
            }
            setErrorMsg(friendlyErr);
            assistantMsgRef.current = { ...assistantMsgRef.current!, content: assistantMsgRef.current!.content + `\n\n**错误**: ${friendlyErr}` };
            setMessages((prev) => prev.map((m) => m.id === assistantMsg.id ? { ...assistantMsgRef.current! } : m));
            setIsStreaming(false);
          },
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : '未知错误';
        let friendlyErr = errMsg;
        if (errMsg.includes('Failed to fetch') || errMsg.includes('NetworkError')) {
          friendlyErr = '无法连接到服务器，请检查网络连接';
        }
        setErrorMsg(friendlyErr);
        assistantMsgRef.current = { ...assistantMsgRef.current!, content: `**错误**: ${friendlyErr}` };
        setMessages((prev) => prev.map((m) => m.id === assistantMsg.id ? { ...assistantMsgRef.current! } : m));
        setIsStreaming(false);
      }
    },
    [isStreaming, settings, mode, litConfig, messages, activeConvId, searchMetaso, searchPubMed]
  );

  // Save conversation when streaming ends
  useEffect(() => {
    if (!isStreaming && messages.length > 0 && activeConvId) {
      saveCurrentConversation(messages, activeConvId, mode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStreaming]);

  const inputPlaceholder = searchingLiterature
    ? '正在检索文献...'
    : isStreaming
      ? '正在生成回复...'
      : mode === 'consultation'
        ? '输入患者信息开始会诊，支持上传病历资料...'
        : '输入麻醉相关问题...';

  /* PLACEHOLDER:RENDER */
  return (
    <div className="flex h-dvh">
      <Sidebar
        open={sidebarOpen}
        conversations={conversations}
        activeId={activeConvId}
        onSelect={handleSelectConversation}
        onNew={handleNewChat}
        onDelete={handleDeleteConversations}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="flex flex-1 flex-col bg-slate-50 dark:bg-slate-950">
        {/* Header */}
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white/80 px-3 py-2.5 backdrop-blur-sm dark:border-slate-700 dark:bg-slate-900/80 sm:px-4">
          <div className="flex items-center gap-2">
            <button onClick={() => setSidebarOpen((v) => !v)} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200" title="历史对话">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5">
                <path fillRule="evenodd" d="M2 4.75A.75.75 0 0 1 2.75 4h14.5a.75.75 0 0 1 0 1.5H2.75A.75.75 0 0 1 2 4.75Zm0 10.5a.75.75 0 0 1 .75-.75h7.5a.75.75 0 0 1 0 1.5h-7.5a.75.75 0 0 1-.75-.75ZM2 10a.75.75 0 0 1 .75-.75h14.5a.75.75 0 0 1 0 1.5H2.75A.75.75 0 0 1 2 10Z" clipRule="evenodd" />
              </svg>
            </button>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                <path d="M10 2a.75.75 0 0 1 .75.75v5.5h5.5a.75.75 0 0 1 0 1.5h-5.5v5.5a.75.75 0 0 1-1.5 0v-5.5h-5.5a.75.75 0 0 1 0-1.5h5.5v-5.5A.75.75 0 0 1 10 2Z" />
              </svg>
            </div>
            <h1 className="hidden text-base font-semibold text-slate-800 dark:text-slate-100 sm:block">麻醉科会诊助手</h1>
            <button onClick={handleNewChat} disabled={isStreaming || messages.length === 0} className="ml-1 flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 active:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800 sm:ml-2" title="新建对话">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                <path d="M5.433 13.917l1.262-3.155A4 4 0 017.58 9.42l6.92-6.918a2.121 2.121 0 013 3l-6.92 6.918c-.383.383-.84.685-1.343.886l-3.154 1.262a.5.5 0 01-.65-.65z" />
                <path d="M3.5 5.75c0-.69.56-1.25 1.25-1.25H10A.75.75 0 0010 3H4.75A2.75 2.75 0 002 5.75v9.5A2.75 2.75 0 004.75 18h9.5A2.75 2.75 0 0017 15.25V10a.75.75 0 00-1.5 0v5.25c0 .69-.56 1.25-1.25 1.25h-9.5c-.69 0-1.25-.56-1.25-1.25v-9.5z" />
              </svg>
              <span className="hidden sm:inline">新对话</span>
            </button>
          </div>

          <div className="hidden sm:block">
            <ModeToggle mode={mode} onChange={setMode} />
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <LiteratureSelector
              config={mode === 'consultation' ? { ...litConfig, enabled: true } : litConfig}
              onChange={(cfg) => setLitConfig(cfg)}
              forcedOn={mode === 'consultation'}
            />
            <button onClick={toggleDarkMode} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200" title={darkMode ? '浅色模式' : '深色模式'}>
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
            <a href="/settings" className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200" title="设置">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4.5 w-4.5">
                <path fillRule="evenodd" d="M8.34 1.804A1 1 0 0 1 9.32 1h1.36a1 1 0 0 1 .98.804l.295 1.473c.497.2.966.46 1.397.772l1.424-.467a1 1 0 0 1 1.164.49l.68 1.178a1 1 0 0 1-.184 1.215l-1.13 1.005a6.025 6.025 0 0 1 0 1.06l1.13 1.005a1 1 0 0 1 .183 1.215l-.68 1.178a1 1 0 0 1-1.163.49l-1.424-.467a5.954 5.954 0 0 1-1.398.772l-.294 1.473A1 1 0 0 1 10.68 19H9.32a1 1 0 0 1-.98-.804l-.295-1.473a5.954 5.954 0 0 1-1.397-.772l-1.424.467a1 1 0 0 1-1.164-.49l-.68-1.178a1 1 0 0 1 .184-1.215l1.13-1.005a6.024 6.024 0 0 1 0-1.06l-1.13-1.005a1 1 0 0 1-.184-1.215l.68-1.178a1 1 0 0 1 1.164-.49l1.424.467c.431-.312.9-.572 1.397-.772l.295-1.473ZM10 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" clipRule="evenodd" />
              </svg>
            </a>
          </div>
        </header>

        {/* Mobile mode toggle */}
        <div className="flex justify-center border-b border-slate-200 bg-white py-2 dark:border-slate-700 dark:bg-slate-900 sm:hidden">
          <ModeToggle mode={mode} onChange={setMode} />
        </div>

        {/* Literature search indicator */}
        {searchingLiterature && <SearchIndicator sources={searchingSources} />}

        {/* Chat area or welcome */}
        {messages.length === 0 ? (
          <WelcomeCard onStartConsult={handleStartConsult} onStartChat={handleStartChat} />
        ) : (
          <div ref={chatContainerRef} className="flex-1 overflow-y-auto px-4 py-4">
            <div className="mx-auto max-w-3xl space-y-4">
              {messages.map((msg) => (
                <ChatMessage key={msg.id} message={msg} isStreaming={isStreaming && msg.id === assistantMsgRef.current?.id} mode={mode} onEdit={handleEditMessage} />
              ))}
              <div ref={messagesEndRef} />
            </div>
          </div>
        )}

        {/* Input area */}
        <div className="border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-900">
          <div className="mx-auto max-w-3xl">
            <ChatInput onSend={handleSend} disabled={isStreaming} placeholder={inputPlaceholder} editingContent={editingContent} />
          </div>
        </div>
      </div>

      {errorMsg && <ErrorToast message={errorMsg} onDismiss={() => setErrorMsg(null)} />}
    </div>
  );
}
