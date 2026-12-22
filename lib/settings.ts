import { AppSettings, APIProvider } from './types';
import { DEFAULT_DEEPSEEK_URL, DEFAULT_PROVIDERS } from './constants';
import { DEFAULT_METASO_SCOPES, normalizeMetasoScopes } from './metaso-search';
import { LITERATURE_CONFIG_KEY } from './literature-config';

const SETTINGS_KEY = 'anesthesia-assistant-settings';
const SETTINGS_CHANGE_EVENT = 'anesthesia-settings-change';

/** 稳定引用：供 useSyncExternalStore 的 getServerSnapshot，禁止每次 new 对象 */
const DEFAULT_SETTINGS: AppSettings = {
  providers: DEFAULT_PROVIDERS,
  activeProviderId: 'deepseek-chat',
  patientInfo: '',
  metasoApiKey: '',
  metasoScopes: [...DEFAULT_METASO_SCOPES],
  replyFactCheckEnabled: true,
};

let cachedRaw: string | null | undefined;
let cachedSettings: AppSettings = DEFAULT_SETTINGS;

export function getDefaultSettings(): AppSettings {
  return DEFAULT_SETTINGS;
}

/** 可安全写入 localStorage 的默认副本（避免改到常量） */
export function createDefaultSettings(): AppSettings {
  return {
    providers: DEFAULT_PROVIDERS.map((p) => ({ ...p })),
    activeProviderId: 'deepseek-chat',
    patientInfo: '',
    metasoApiKey: '',
    metasoScopes: [...DEFAULT_METASO_SCOPES],
    replyFactCheckEnabled: true,
  };
}

function normalizeSettings(parsed: unknown): AppSettings {
  const base = createDefaultSettings();
  if (!parsed || typeof parsed !== 'object') return base;

  const raw = parsed as Partial<AppSettings>;
  const providers = Array.isArray(raw.providers)
    ? raw.providers
        .filter((p): p is APIProvider => !!p && typeof p === 'object' && typeof p.id === 'string')
        .map((p) => ({
          id: p.id,
          name: typeof p.name === 'string' ? p.name : '',
          apiUrl: typeof p.apiUrl === 'string' ? p.apiUrl : '',
          apiKey: typeof p.apiKey === 'string' ? p.apiKey : '',
          model: typeof p.model === 'string' ? p.model : '',
        }))
    : base.providers;

  const activeProviderId =
    typeof raw.activeProviderId === 'string' && providers.some((p) => p.id === raw.activeProviderId)
      ? raw.activeProviderId
      : providers[0]?.id ?? base.activeProviderId;

  return {
    providers: providers.length > 0 ? providers : base.providers,
    activeProviderId,
    patientInfo: typeof raw.patientInfo === 'string' ? raw.patientInfo : '',
    metasoApiKey: typeof raw.metasoApiKey === 'string' ? raw.metasoApiKey : '',
    metasoScopes: normalizeMetasoScopes(raw.metasoScopes),
    // 缺省 true：医疗场景默认开启；仅显式 false 时关闭
    replyFactCheckEnabled: raw.replyFactCheckEnabled === false ? false : true,
  };
}

/**
 * getSnapshot：同一份 localStorage 原文必须返回同一引用，
 * 否则 useSyncExternalStore 会判定“每次都变了”而无限重渲染。
 */
export function loadSettings(): AppSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw === cachedRaw) return cachedSettings;
    if (!raw) {
      cachedRaw = null;
      cachedSettings = DEFAULT_SETTINGS;
      return cachedSettings;
    }
    cachedRaw = raw;
    cachedSettings = normalizeSettings(JSON.parse(raw));
    return cachedSettings;
  } catch {
    // 隐私模式可能禁止读写，解析错误时也保留原值供恢复。
    cachedRaw = null;
    cachedSettings = DEFAULT_SETTINGS;
    return cachedSettings;
  }
}

export function saveSettings(settings: AppSettings): void {
  if (typeof window === 'undefined') return;
  const normalized = normalizeSettings(settings);
  const raw = JSON.stringify(normalized);
  localStorage.setItem(SETTINGS_KEY, raw);
  cachedRaw = raw;
  cachedSettings = normalized;
  window.dispatchEvent(new Event(SETTINGS_CHANGE_EVENT));
}

/** 供 useSyncExternalStore 订阅本页与跨标签 settings 变更 */
export function subscribeSettings(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  // 其他标签页保存会话时不应重建检索配置，否则会中止本页正在进行的补查。
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SETTINGS_KEY || event.key === LITERATURE_CONFIG_KEY) {
      onStoreChange();
    }
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(SETTINGS_CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(SETTINGS_CHANGE_EVENT, onStoreChange);
  };
}

export function getActiveProvider(settings: AppSettings): APIProvider | undefined {
  return settings.providers.find((p) => p.id === settings.activeProviderId);
}

/** DeepSeek 搜索和语音使用官方固定地址，不携带其他提供商的密钥。 */
export function getDeepSeekToolKey(provider?: APIProvider) {
  if (!provider?.apiUrl?.trim()) return provider?.apiKey;
  try {
    if (new URL(provider.apiUrl).origin === new URL(DEFAULT_DEEPSEEK_URL).origin) return provider.apiKey;
  } catch { /* 地址未填写完整时不传凭据。 */ }
  return undefined;
}
