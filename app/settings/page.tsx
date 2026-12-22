'use client';

import { useState, useEffect, useRef, useSyncExternalStore } from 'react';
import Link from 'next/link';
import type { AppSettings, APIProvider } from '@/lib/types';
import {
  loadSettings,
  saveSettings,
  getDefaultSettings,
  createDefaultSettings,
  subscribeSettings,
} from '@/lib/settings';
import {
  ALL_METASO_SCOPES,
  METASO_SCOPE_INFO,
  normalizeMetasoScopes,
} from '@/lib/metaso-search';

function Toast({
  message,
  tone = 'ok',
  onClose,
}: {
  message: string;
  tone?: 'ok' | 'err';
  onClose: () => void;
}) {
  useEffect(() => {
    const timer = setTimeout(onClose, 3200);
    return () => clearTimeout(timer);
  }, [onClose]);

  return (
    <div
      role={tone === 'err' ? 'alert' : 'status'}
      className={`fixed top-[max(1rem,env(safe-area-inset-top))] right-4 z-50 max-w-[calc(100vw-2rem)] rounded-xl px-5 py-3 text-sm font-medium break-words text-white shadow-lg sm:max-w-md ${
        tone === 'ok' ? 'bg-green-600' : 'bg-red-600'
      }`}
    >
      {message}
    </div>
  );
}

export default function SettingsPage() {
  const stored = useSyncExternalStore(subscribeSettings, loadSettings, getDefaultSettings);
  const [draft, setDraft] = useState<AppSettings | null>(null);
  const settings = draft ?? stored;
  const { providers, activeProviderId, metasoApiKey, replyFactCheckEnabled } = settings;
  const factCheckOn = replyFactCheckEnabled !== false;
  const metasoScopes = normalizeMetasoScopes(settings.metasoScopes);
  const [toast, setToast] = useState<{ message: string; tone: 'ok' | 'err' } | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const testRequest = useRef<AbortController | null>(null);
  const dirty = draft !== null;

  useEffect(() => {
    if (!dirty) return;
    const prompt = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', prompt);
    return () => window.removeEventListener('beforeunload', prompt);
  }, [dirty]);

  useEffect(() => () => testRequest.current?.abort(), []);

  function showToast(msg: string, tone: 'ok' | 'err' = 'ok') {
    setToast({ message: msg, tone });
  }

  async function testProvider(provider: APIProvider) {
    testRequest.current?.abort();
    const controller = new AbortController();
    testRequest.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 30_000);
    setTestingId(provider.id);
    try {
      const res = await fetch('/api/test-connection', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiUrl: provider.apiUrl,
          apiKey: provider.apiKey,
          model: provider.model,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; preview?: string };
      if (testRequest.current !== controller) return;
      if (data.ok) {
        showToast(`「${provider.name}」连接成功${data.preview ? `：${data.preview}` : ''}`, 'ok');
      } else {
        const hint = [401, 403].includes(res.status) ? '请检查密钥和访问权限' :
          res.status === 429 ? '请求过于频繁，请稍后重试' : '请检查接口和模型配置';
        showToast(`「${provider.name}」连接失败（HTTP ${res.status}），${hint}`, 'err');
      }
    } catch {
      if (testRequest.current !== controller) return;
      showToast(controller.signal.aborted ? '测试连接超时，请稍后重试。' : '连接失败，请检查网络和接口配置。', 'err');
    } finally {
      window.clearTimeout(timer);
      if (testRequest.current === controller) {
        testRequest.current = null;
        setTestingId(null);
      }
    }
  }

  function patch(partial: Partial<AppSettings>) {
    const next = { ...settings, ...partial };
    setDraft(JSON.stringify(next) === JSON.stringify(stored) ? null : next);
  }

  function updateProvider(id: string, field: keyof APIProvider, value: string) {
    patch({
      providers: providers.map((p) => (p.id === id ? { ...p, [field]: value } : p)),
    });
  }

  function addProvider() {
    const newProvider: APIProvider = {
      id: Date.now().toString(),
      name: '新配置',
      apiUrl: '',
      apiKey: '',
      model: '',
    };
    patch({ providers: [...providers, newProvider] });
    requestAnimationFrame(() => document.getElementById(`provider-name-${newProvider.id}`)?.focus());
  }

  function deleteProvider(id: string) {
    const next = providers.filter((p) => p.id !== id);
    patch({
      providers: next,
      activeProviderId:
        activeProviderId === id && next.length > 0 ? next[0].id : activeProviderId,
    });
  }

  function persist(next: AppSettings): boolean {
    try {
      saveSettings(next);
      return true;
    } catch {
      showToast('未能保存设置，请检查浏览器存储权限和剩余空间。', 'err');
      return false;
    }
  }

  function saveAll() {
    if (persist({
      ...settings,
      providers: providers.map((p) => ({
        ...p, name: p.name.trim(), model: p.model.trim(), apiUrl: p.apiUrl.trim(), apiKey: p.apiKey.trim(),
      })),
      metasoApiKey: settings.metasoApiKey?.trim(),
    })) {
      setDraft(null);
      showToast('所有设置已保存');
    }
  }

  function resetAll() {
    if (!window.confirm('将所有模型配置、秘塔范围和复核开关改回默认值？保存后生效。')) return;
    patch(createDefaultSettings());
    showToast('已载入默认设置，点击底部保存后生效。');
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pt-8">
      {toast && (
        <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />
      )}

      <Link
        href="/"
        onNavigate={(event) => {
          if (dirty && !window.confirm('还有未保存的设置。放弃修改并返回对话？')) event.preventDefault();
        }}
        className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm text-slate-600 transition-colors hover:text-slate-800 dark:text-slate-300 dark:hover:text-slate-200"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 20 20"
          fill="currentColor"
          className="pointer-events-none h-4 w-4"
          aria-hidden
        >
          <path
            fillRule="evenodd"
            d="M17 10a.75.75 0 0 1-.75.75H5.612l4.158 3.96a.75.75 0 1 1-1.04 1.08l-5.5-5.25a.75.75 0 0 1 0-1.08l5.5-5.25a.75.75 0 1 1 1.04 1.08L5.612 9.25H16.25A.75.75 0 0 1 17 10Z"
            clipRule="evenodd"
          />
        </svg>
        返回对话
      </Link>

      <h1 className="text-2xl font-bold text-slate-800 dark:text-slate-100">设置</h1>
      <nav aria-label="设置分区" className="mt-3 mb-7 flex flex-wrap gap-x-5 text-sm font-medium text-blue-700 dark:text-blue-300">
        <a className="inline-flex min-h-10 items-center hover:underline" href="#models">模型接口</a>
        <a className="inline-flex min-h-10 items-center hover:underline" href="#metaso">秘塔检索</a>
        <a className="inline-flex min-h-10 items-center hover:underline" href="#review">事实复核</a>
      </nav>

      <section id="models" className="mb-10 scroll-mt-5">
        <h2 className="mb-1 text-lg font-semibold text-slate-700 dark:text-slate-200">API 配置</h2>
        <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
          默认接口可使用服务端密钥。自定义接口请填写对应密钥。测试连接使用当前填写的内容，所有修改统一在页面底部保存。
        </p>

        <div className="space-y-4">
          {providers.map((provider) => (
            <div
              key={provider.id}
              className={`rounded-xl border p-5 transition-colors ${
                activeProviderId === provider.id
                  ? 'border-blue-300 bg-blue-50/40 dark:border-blue-700 dark:bg-blue-900/20'
                  : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800'
              }`}
            >
              <div className="mb-4 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => patch({ activeProviderId: provider.id })}
                  aria-pressed={activeProviderId === provider.id}
                  className={`min-h-10 rounded-xl px-3 py-1 text-sm font-medium transition-colors ${
                    activeProviderId === provider.id
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-400 dark:hover:bg-slate-600'
                  }`}
                >
                  {activeProviderId === provider.id ? '当前选中' : '选用此模型'}
                </button>
                {providers.length > 1 && (
                  <button
                    type="button"
                    onClick={() => deleteProvider(provider.id)}
                    aria-label={`删除配置 ${provider.name}`}
                    className="grid size-11 place-items-center rounded-xl text-slate-500 transition-colors hover:bg-red-50 hover:text-red-500 dark:text-slate-400 dark:hover:bg-red-900/30"
                    title="删除"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                      <path fillRule="evenodd" d="M8.75 1A2.75 2.75 0 0 0 6 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 1 0 .23 1.482l.149-.022.841 10.518A2.75 2.75 0 0 0 7.596 19h4.807a2.75 2.75 0 0 0 2.742-2.53l.841-10.519.149.023a.75.75 0 0 0 .23-1.482A41.03 41.03 0 0 0 14 4.193V3.75A2.75 2.75 0 0 0 11.25 1h-2.5ZM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4ZM8.58 7.72a.75.75 0 0 1 .7.797l-.5 6a.75.75 0 1 1-1.497-.124l.5-6a.75.75 0 0 1 .797-.672Zm3.637.672a.75.75 0 0 0-1.497.124l.5 6a.75.75 0 1 0 1.497-.124l-.5-6Z" clipRule="evenodd" />
                    </svg>
                  </button>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor={`provider-name-${provider.id}`} className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">名称</label>
                  <input
                    id={`provider-name-${provider.id}`}
                    type="text"
                    value={provider.name}
                    onChange={(e) => updateProvider(provider.id, 'name', e.target.value)}
                    className="min-h-11 w-full scroll-mb-28 rounded-lg border border-slate-200 bg-white px-3 py-2 text-base text-slate-800 outline-none sm:text-sm transition-colors focus:border-blue-400 focus:ring-1 focus:ring-blue-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                  />
                </div>
                <div>
                  <label htmlFor={`provider-model-${provider.id}`} className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">模型名称</label>
                  <input
                    id={`provider-model-${provider.id}`}
                    type="text"
                    value={provider.model}
                    onChange={(e) => updateProvider(provider.id, 'model', e.target.value)}
                    placeholder="deepseek-chat"
                    className="min-h-11 w-full scroll-mb-28 rounded-lg border border-slate-200 bg-white px-3 py-2 text-base text-slate-800 outline-none sm:text-sm transition-colors focus:border-blue-400 focus:ring-1 focus:ring-blue-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor={`provider-url-${provider.id}`} className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">API URL</label>
                  <input
                    id={`provider-url-${provider.id}`}
                    inputMode="url"
                    spellCheck={false}
                    type="text"
                    value={provider.apiUrl}
                    onChange={(e) => updateProvider(provider.id, 'apiUrl', e.target.value)}
                    placeholder="https://api.deepseek.com/v1/chat/completions"
                    className="min-h-11 w-full scroll-mb-28 rounded-lg border border-slate-200 bg-white px-3 py-2 text-base text-slate-800 outline-none sm:text-sm transition-colors focus:border-blue-400 focus:ring-1 focus:ring-blue-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor={`provider-key-${provider.id}`} className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">API Key</label>
                  <input
                    id={`provider-key-${provider.id}`}
                    autoComplete="off"
                    type="password"
                    value={provider.apiKey}
                    onChange={(e) => updateProvider(provider.id, 'apiKey', e.target.value)}
                    placeholder="sk-..."
                    className="min-h-11 w-full scroll-mb-28 rounded-lg border border-slate-200 bg-white px-3 py-2 text-base text-slate-800 outline-none sm:text-sm transition-colors focus:border-blue-400 focus:ring-1 focus:ring-blue-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                  />
                </div>
              </div>
              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => testProvider(provider)}
                  disabled={testingId !== null}
                  className="min-h-11 rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 transition-colors hover:border-blue-300 hover:text-blue-700 disabled:opacity-50 dark:border-slate-600 dark:text-slate-300 dark:hover:border-blue-600 dark:hover:text-blue-300"
                >
                  {testingId === provider.id ? '测试中…' : '测试连接'}
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 flex items-center gap-3">
          <button
            type="button"
            onClick={addProvider}
            className="min-h-11 rounded-lg border border-dashed border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 transition-colors hover:border-blue-400 hover:text-blue-600 dark:border-slate-600 dark:text-slate-400 dark:hover:border-blue-500 dark:hover:text-blue-400"
          >
            + 添加配置
          </button>
        </div>
      </section>

      <section id="metaso" className="mb-10 scroll-mt-5">
        <h2 className="mb-1 text-lg font-semibold text-slate-700 dark:text-slate-200">秘塔检索 API 配置</h2>
        <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
          调用官网 <code className="text-xs">/api/v1/search</code>
          。保存后，检索范围会同步到聊天页的「联网」面板。
        </p>
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-800">
          <div>
            <label htmlFor="metaso-key" className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">秘塔 API Key</label>
            <input
              id="metaso-key"
              autoComplete="off"
              type="password"
              value={metasoApiKey || ''}
              onChange={(e) => patch({ metasoApiKey: e.target.value })}
              placeholder="Bearer token..."
              className="min-h-11 w-full scroll-mb-28 rounded-lg border border-slate-200 bg-white px-3 py-2 text-base text-slate-800 outline-none sm:text-sm transition-colors focus:border-blue-400 focus:ring-1 focus:ring-blue-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
            />
            <p className="mt-1.5 text-xs text-slate-400 dark:text-slate-500">
              填写后优先使用您的 Key，留空则使用系统默认 Key。
            </p>
          </div>

          <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-700">
            <p className="mb-1 text-xs font-medium text-slate-600 dark:text-slate-400">默认检索范围 · 至少保留一项</p>
            <p className="mb-3 text-[11px] text-slate-400 dark:text-slate-500">
              默认开学术+文库。图片/视频缺少可核对文字时不宜作剂量依据，请谨慎开启。
            </p>
            <div className="space-y-2">
              {ALL_METASO_SCOPES.map((scope) => {
                const info = METASO_SCOPE_INFO[scope];
                const on = metasoScopes.includes(scope);
                return (
                  <label
                    key={scope}
                    className={`flex hand items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors ${
                      on
                        ? 'border-purple-200 bg-purple-50/80 dark:border-purple-700 dark:bg-purple-900/20'
                        : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/40'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={on && metasoScopes.length === 1}
                      onChange={() => {
                        const set = new Set(metasoScopes);
                        if (set.has(scope)) {
                          if (set.size <= 1) return;
                          set.delete(scope);
                        } else {
                          set.add(scope);
                        }
                        patch({ metasoScopes: ALL_METASO_SCOPES.filter((s) => set.has(s)) });
                      }}
                      className="mt-0.5 size-[18px] rounded border-slate-300 text-purple-600 focus:ring-purple-500"
                    />
                    <span className="min-w-0">
                      <span className="text-sm font-medium text-slate-700 dark:text-slate-200">{info.label}</span>
                      <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{info.desc}</span>
                      <span className="mt-0.5 block font-mono text-[10px] text-slate-400">scope={scope}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <section id="review" className="mb-10 scroll-mt-5">
        <h2 className="mb-1 text-lg font-semibold text-slate-700 dark:text-slate-200">事实与引用复核</h2>
        <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
          联网时会尝试读取公开 PDF，逐条核对引用并补查缺失依据。模型会收到待核对的正文、文献片段及相关 PDF 页图，可能增加等待时间和 API 用量。
          复核保留原稿，标出证据冲突和需要人工确认的地方。
        </p>
        <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 dark:border-slate-700 dark:bg-slate-800">
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">自动复核正文和引用</p>
            <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
              默认开启。关闭后仍可在有编号引用的回复下手动发起联网核对。
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="自动复核正文和引用"
            aria-checked={factCheckOn}
            onClick={() => patch({ replyFactCheckEnabled: !factCheckOn })}
            className="inline-flex min-h-11 shrink-0 items-center gap-2 pl-3 text-sm font-medium"
          >
            {factCheckOn ? '开启' : '关闭'}
            <span className={`inline-flex h-7 w-12 items-center rounded-full transition-colors ${factCheckOn ? 'bg-blue-600' : 'bg-slate-400 dark:bg-slate-600'}`}>
              <span className={`size-5 rounded-full bg-white shadow transition-transform ${factCheckOn ? 'translate-x-6' : 'translate-x-1'}`} />
            </span>
          </button>
        </div>
      </section>

      <section className="mb-10 rounded-xl border border-blue-100 bg-blue-50/30 p-5 dark:border-blue-800 dark:bg-blue-900/20">
        <h2 className="mb-2 text-lg font-semibold text-slate-700 dark:text-slate-200">使用说明</h2>
        <ul className="space-y-1.5 text-sm text-slate-600 dark:text-slate-400">
          <li>- 会诊模式：结构化患者信息随会话隔离保存，切换对话不会串台</li>
          <li>- 附件可多选（有大小上限）；图片可单张删除；支持拖放上传</li>
          <li>- 「联网检索」可开关，并可调整秘塔 / PubMed / DeepSeek 权重</li>
          <li>- 自动复核默认开启。补检文献单独列出，原稿和引用编号保留。</li>
          <li>- 助手消息可「重新生成」；生成中可停止</li>
          <li>- 点击文献编号可查看核对依据。只取得摘要或摘录时，请另行确认原文。</li>
          <li>- 上方可为每套模型点「测试连接」验证 Key</li>
          <li>- 侧边栏「历史」可恢复对话；输出仅供临床参考</li>
        </ul>
      </section>

      <section className="mb-10 rounded-xl border border-red-100 bg-red-50/30 p-5 dark:border-red-800 dark:bg-red-900/20">
        <h2 className="mb-1 text-lg font-semibold text-slate-700 dark:text-slate-200">重置</h2>
        <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
          载入默认模型、秘塔范围与复核开关，保存后生效。历史对话将保留。
        </p>
        <button
          type="button"
          onClick={resetAll}
          className="min-h-11 rounded-lg bg-red-600 px-5 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-red-700"
        >
          恢复默认设置
        </button>
      </section>
      <footer className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(15,23,42,0.04)] backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-[46rem] items-center gap-2">
          <p role="status" className="min-w-0 flex-1 text-xs font-medium text-slate-600 sm:text-sm dark:text-slate-300">
            {dirty ? '有未保存的修改' : '设置已保存'}
          </p>
          {dirty && (
            <button type="button" onClick={() => setDraft(null)}
              className="min-h-11 shrink-0 rounded-xl px-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
              撤销修改
            </button>
          )}
          <button type="button" onClick={saveAll} disabled={!dirty}
            className="min-h-11 shrink-0 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            保存设置
          </button>
        </div>
      </footer>
    </div>
  );
}
