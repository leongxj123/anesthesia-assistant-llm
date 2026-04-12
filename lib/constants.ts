export const DEFAULT_DEEPSEEK_URL = 'https://api.deepseek.com/v1/chat/completions';
export const DEFAULT_METASO_URL = 'https://metaso.cn/api/v1/chat/completions';
export const DEFAULT_MODEL = 'deepseek-chat';
export const METASO_MODEL = 'fast_thinking';

export const DEFAULT_PROVIDERS = [
  {
    id: 'deepseek-chat',
    name: 'DeepSeek Chat',
    apiUrl: DEFAULT_DEEPSEEK_URL,
    apiKey: '',
    model: 'deepseek-chat',
  },
  {
    id: 'deepseek-reasoner',
    name: 'DeepSeek Reasoner',
    apiUrl: DEFAULT_DEEPSEEK_URL,
    apiKey: '',
    model: 'deepseek-reasoner',
  },
];

export const FREE_CHAT_SYSTEM_PROMPT = `你是一名经验丰富的麻醉科医师助手，可以回答与麻醉医学、围术期管理、疼痛治疗等相关的任何问题。请用专业、准确、有条理的语言回答。如果涉及临床决策，请注明相关指南或共识依据。`;
