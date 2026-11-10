'use client';

import { useState, useEffect, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { AppSettings, APIProvider } from '@/lib/types';
import {
  loadSettings,
  saveSettings,
  getDefaultSettings,
  subscribeSettings,
} from '@/lib/settings';
import { DEFAULT_PROVIDERS } from '@/lib/constants';

function Toast({ message, onClose }: { message: string; onClose: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onClose, 2000);
    return () => clearTimeout(timer);
  }, [onClose]);

  return (
    <div className="fixed top-4 right-4 z-50 sm:top-6 sm:right-6 rounded-lg bg-green-600 px-5 py-3 text-sm font-medium text-white shadow-lg">
      {message}
    </div>
  );
}

export default function SettingsPage() {
  const stored = useSyncExternalStore(subscribeSettings, loadSettings, getDefaultSettings);
  const [draft, setDraft] = useState<AppSettings | null>(null);
  const settings = draft ?? stored;
  const { providers, activeProviderId, metasoApiKey } = settings;
  const [toast, setToast] = useState('');

  function showToast(msg: string) {
    setToast(msg);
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
    const defaults: AppSettings = {
      providers: DEFAULT_PROVIDERS,
      activeProviderId: 'deepseek-chat',
      patientInfo: '',
      metasoApiKey: '',
    };
    saveSettings(defaults);
    setDraft(null);
    showToast('已恢复默认设置');
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-4 sm:py-8">
      {toast && <Toast message={toast} onClose={() => setToast('')} />}

      <Link
        href="/"
        className="mb-6 inline-flex items-center gap-1 text-sm text-slate-500 transition-colors hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
      >
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
          <path fillRule="evenodd" d="M17 10a.75.75 0 0 1-.75.75H5.612l4.158 3.96a.75.75 0 1 1-1.04 1.08l-5.5-5.25a.75.75 0 0 1 0-1.08l5.5-5.25a.75.75 0 1 1 1.04 1.08L5.612 9.25H16.25A.75.75 0 0 1 17 10Z" clipRule="evenodd" />
        </svg>
        返回
      </Link>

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
        <h2 className="mb-1 text-lg font-semibold text-slate-700 dark:text-slate-200">秘塔学术 API 配置</h2>
        <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
          配置秘塔学术文献检索的 API Key。如不填写，将使用系统默认配置。
        </p>
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-800">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">秘塔学术 API Key</label>
            <input
              type="password"
              value={metasoApiKey || ''}
              onChange={(e) => patch({ metasoApiKey: e.target.value })}
              placeholder="Bearer token..."
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-blue-400 focus:ring-1 focus:ring-blue-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
            />
            <p className="mt-1.5 text-xs text-slate-400 dark:text-slate-500">
              用于文献检索功能。填写后将优先使用您的 Key，留空则使用系统默认 Key。
            </p>
          </div>
        </div>
      </section>

      <section className="mb-10 rounded-xl border border-blue-100 bg-blue-50/30 p-5 dark:border-blue-800 dark:bg-blue-900/20">
        <h2 className="mb-2 text-lg font-semibold text-slate-700 dark:text-slate-200">使用说明</h2>
        <ul className="space-y-1.5 text-sm text-slate-600 dark:text-slate-400">
          <li>- 会诊模式：可填写结构化患者信息，或粘贴病例 / 上传附件</li>
          <li>- 附件可多选；图片缩略图右上角可单张删除，亦可「全部清除」</li>
          <li>- 附件：.txt / PDF 文本提取；图片使用 deepseek-flash Vision，并参与多轮对话</li>
          <li>- 「联网检索」可随时开关；开启后可选 DeepSeek 联网 / 秘塔 / PubMed</li>
          <li>- 多轮追问建议关闭联网，基于上文连续对话；需要补证据时再打开</li>
          <li>- Agent 工作流：检索规划 → 工具检索 → 相关过滤 → 增强生成</li>
          <li>- 欢迎页提供脱敏样例，可一键演示评测病例</li>
          <li>- 侧边栏可「清空本地历史」，病历默认仅存本机浏览器</li>
          <li>- 输出仅供临床参考，不构成诊疗建议</li>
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
