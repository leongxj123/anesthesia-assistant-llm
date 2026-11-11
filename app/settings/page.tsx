'use client';

import { useState, useEffect, useSyncExternalStore } from 'react';
import { AppSettings, APIProvider, MetasoScope } from '@/lib/types';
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
      className={`fixed top-4 right-4 z-50 sm:top-6 sm:right-6 rounded-lg px-5 py-3 text-sm font-medium text-white shadow-lg ${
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

  function showToast(msg: string, tone: 'ok' | 'err' = 'ok') {
    setToast({ message: msg, tone });
  }

  async function testProvider(provider: APIProvider) {
    setTestingId(provider.id);
    try {
      const res = await fetch('/api/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiUrl: provider.apiUrl,
          apiKey: provider.apiKey,
          model: provider.model,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; preview?: string };
      if (data.ok) {
        showToast(`「${provider.name}」连接成功${data.preview ? `：${data.preview}` : ''}`, 'ok');
      } else {
        showToast(`「${provider.name}」连接失败：${data.error || `HTTP ${res.status}`}`, 'err');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '网络错误';
      showToast(`「${provider.name}」连接失败：${msg}`, 'err');
    } finally {
      setTestingId(null);
    }
  }

  function patch(partial: Partial<AppSettings>) {
    setDraft({ ...settings, ...partial });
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
  }

  function deleteProvider(id: string) {
    const next = providers.filter((p) => p.id !== id);
    patch({
      providers: next,
      activeProviderId:
        activeProviderId === id && next.length > 0 ? next[0].id : activeProviderId,
    });
  }

  function saveApiSettings() {
    saveSettings(settings);
    setDraft(null);
    showToast('API 配置已保存');
  }

  function resetAll() {
    saveSettings(createDefaultSettings());
    setDraft(null);
    showToast('已恢复默认设置');
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-4 sm:py-8">
      {toast && (
        <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />
      )}

      <a
        href="/"
        onClick={(e) => {
          e.preventDefault();
          window.location.assign('/');
        }}
        className="mb-6 inline-flex items-center gap-1 text-sm text-slate-500 transition-colors hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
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
        返回
      </a>

      <h1 className="mb-8 text-2xl font-bold text-slate-800 dark:text-slate-100">设置</h1>

      <section className="mb-10">
        <h2 className="mb-1 text-lg font-semibold text-slate-700 dark:text-slate-200">API 配置</h2>
        <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
          配置您的AI模型接口。如不填写，将使用系统默认的DeepSeek接口。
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
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    activeProviderId === provider.id
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-400 dark:hover:bg-slate-600'
                  }`}
                >
                  {activeProviderId === provider.id ? '当前使用' : '设为使用'}
                </button>
                {providers.length > 1 && (
                  <button
                    type="button"
                    onClick={() => deleteProvider(provider.id)}
                    className="rounded p-1 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-900/30"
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
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">名称</label>
                  <input
                    type="text"
                    value={provider.name}
                    onChange={(e) => updateProvider(provider.id, 'name', e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-blue-400 focus:ring-1 focus:ring-blue-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">模型名称</label>
                  <input
                    type="text"
                    value={provider.model}
                    onChange={(e) => updateProvider(provider.id, 'model', e.target.value)}
                    placeholder="deepseek-chat"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-blue-400 focus:ring-1 focus:ring-blue-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">API URL</label>
                  <input
                    type="text"
                    value={provider.apiUrl}
                    onChange={(e) => updateProvider(provider.id, 'apiUrl', e.target.value)}
                    placeholder="https://api.deepseek.com/v1/chat/completions"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-blue-400 focus:ring-1 focus:ring-blue-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">API Key</label>
                  <input
                    type="password"
                    value={provider.apiKey}
                    onChange={(e) => updateProvider(provider.id, 'apiKey', e.target.value)}
                    placeholder="sk-..."
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-blue-400 focus:ring-1 focus:ring-blue-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                  />
                </div>
              </div>
              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => testProvider(provider)}
                  disabled={testingId === provider.id}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-blue-300 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:text-slate-300 dark:hover:border-blue-600 dark:hover:text-blue-300"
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
            className="rounded-lg border border-dashed border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 transition-colors hover:border-blue-400 hover:text-blue-600 dark:border-slate-600 dark:text-slate-400 dark:hover:border-blue-500 dark:hover:text-blue-400"
          >
            + 添加配置
          </button>
          <button
            type="button"
            onClick={saveApiSettings}
            className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-blue-700"
          >
            保存 API 配置
          </button>
        </div>
      </section>

      <section className="mb-10">
        <h2 className="mb-1 text-lg font-semibold text-slate-700 dark:text-slate-200">秘塔检索 API 配置</h2>
        <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
          调用官网 <code className="text-xs">/api/v1/search</code>
          。可分别开启学术、文库、图片、视频；聊天页「联网」面板也可临时改范围。
        </p>
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-800">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">秘塔 API Key</label>
            <input
              type="password"
              value={metasoApiKey || ''}
              onChange={(e) => patch({ metasoApiKey: e.target.value })}
              placeholder="Bearer token..."
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-blue-400 focus:ring-1 focus:ring-blue-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
            />
            <p className="mt-1.5 text-xs text-slate-400 dark:text-slate-500">
              填写后优先用您的 Key；留空则用系统默认 Key。改完请点上方「保存 API 配置」。
            </p>
          </div>

          <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-700">
            <p className="mb-1 text-xs font-medium text-slate-600 dark:text-slate-400">默认检索范围</p>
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
                    className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors ${
                      on
                        ? 'border-purple-200 bg-purple-50/80 dark:border-purple-700 dark:bg-purple-900/20'
                        : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/40'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => {
                        const set = new Set(metasoScopes);
                        if (set.has(scope)) {
                          if (set.size <= 1) return;
                          set.delete(scope);
                        } else {
                          set.add(scope);
                        }
                        const next = ALL_METASO_SCOPES.filter((s) => set.has(s)) as MetasoScope[];
                        const nextSettings = { ...settings, metasoScopes: next };
                        setDraft(nextSettings);
                        saveSettings(nextSettings);
                        setDraft(null);
                        try {
                          const raw = localStorage.getItem('litConfig');
                          const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
                          localStorage.setItem(
                            'litConfig',
                            JSON.stringify({ ...parsed, metasoScopes: next })
                          );
                        } catch {
                          /* ignore */
                        }
                        showToast(`已更新秘塔范围：${next.map((s) => METASO_SCOPE_INFO[s].label).join('、')}`);
                      }}
                      className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-purple-600 focus:ring-purple-500"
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

      <section className="mb-10">
        <h2 className="mb-1 text-lg font-semibold text-slate-700 dark:text-slate-200">回复前事实复核</h2>
        <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
          生成时就会按摘录挂依据。开启后额外：扫描无据主张并
          <span className="font-medium text-slate-600 dark:text-slate-300">联网补检索</span>
          ，随即把可核对引用写回正文；最后只做划线复核（给改法建议，
          <strong className="font-medium text-slate-600 dark:text-slate-300">不再改正文</strong>
          ）。开启后每轮可能多几次 API / 检索。
        </p>
        <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 dark:border-slate-700 dark:bg-slate-800">
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">启用回复前复核</p>
            <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
              默认开启。关闭可加快出字，但须自行更仔细核对医疗数字。
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={factCheckOn}
            onClick={() => {
              const next = { ...settings, replyFactCheckEnabled: !factCheckOn };
              setDraft(next);
              saveSettings(next);
              setDraft(null);
              showToast(factCheckOn ? '已关闭回复前复核' : '已开启回复前复核');
            }}
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
              factCheckOn ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-600'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                factCheckOn ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </section>

      <section className="mb-10 rounded-xl border border-blue-100 bg-blue-50/30 p-5 dark:border-blue-800 dark:bg-blue-900/20">
        <h2 className="mb-2 text-lg font-semibold text-slate-700 dark:text-slate-200">使用说明</h2>
        <ul className="space-y-1.5 text-sm text-slate-600 dark:text-slate-400">
          <li>- 会诊模式：结构化患者信息随会话隔离保存，切换对话不会串台</li>
          <li>- 附件可多选（有大小上限）；图片可单张删除；支持拖放上传</li>
          <li>- 「联网检索」可开关，并可调整秘塔 / PubMed / DeepSeek 权重</li>
          <li>- 「回复前事实复核」默认开：缺口补检索后先写回依据，复核只划线</li>
          <li>- 助手消息可「重新生成」；生成中可停止</li>
          <li>- Agent：检索过滤 → 写正文依据 →（可选）补检并写回依据 → 划线复核</li>
          <li>- 上方可为每套模型点「测试连接」验证 Key</li>
          <li>- 侧边栏「历史」可恢复对话；输出仅供临床参考</li>
        </ul>
      </section>

      <section className="mb-10 rounded-xl border border-red-100 bg-red-50/30 p-5 dark:border-red-800 dark:bg-red-900/20">
        <h2 className="mb-1 text-lg font-semibold text-slate-700 dark:text-slate-200">重置</h2>
        <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
          恢复所有 API 配置为默认值。
        </p>
        <button
          type="button"
          onClick={resetAll}
          className="rounded-lg bg-red-600 px-5 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-red-700"
        >
          恢复默认设置
        </button>
      </section>
    </div>
  );
}
