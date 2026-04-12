import { AppSettings, APIProvider } from './types';
import { DEFAULT_PROVIDERS } from './constants';

const SETTINGS_KEY = 'anesthesia-assistant-settings';

export function getDefaultSettings(): AppSettings {
  return {
    providers: DEFAULT_PROVIDERS,
    activeProviderId: 'deepseek-chat',
    patientInfo: '',
    metasoApiKey: '',
  };
}

export function loadSettings(): AppSettings {
  if (typeof window === 'undefined') return getDefaultSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return getDefaultSettings();
    return JSON.parse(raw) as AppSettings;
  } catch (err) {
    console.warn('[Settings] 设置数据解析失败，已恢复默认:', err);
    // Remove corrupt data and start fresh
    localStorage.removeItem(SETTINGS_KEY);
    return getDefaultSettings();
  }
}

export function saveSettings(settings: AppSettings): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function getActiveProvider(settings: AppSettings): APIProvider | undefined {
  return settings.providers.find((p) => p.id === settings.activeProviderId);
}
