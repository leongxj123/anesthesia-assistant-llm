export interface APIProvider {
  id: string;
  name: string;
  apiUrl: string;
  apiKey: string;
  model: string;
}

export interface AppSettings {
  providers: APIProvider[];
  activeProviderId: string;
  patientInfo: string;
  metasoApiKey?: string;
}

export interface MessageImage {
  name: string;
  dataUrl: string;
}

export interface ChatMessage {
  id: string;
  role: 'system' | 'user' | 'assistant';
  content: string;
  /** Vision 原图（仅 user）；多轮时一并回传给 deepseek-flash */
  images?: MessageImage[];
  citations?: Citation[];
  reasoning?: string;
  timestamp: number;
}

export interface Citation {
  title: string;
  link: string;
  date?: string;
  authors?: string[];
  source?: 'pubmed' | 'metaso' | 'deepseek';
  journal?: string;
  pmid?: string;
  snippet?: string;
}

export type LiteratureSource = 'pubmed' | 'metaso' | 'deepseek';

export interface LiteratureConfig {
  /** 是否开启联网/文献检索（会诊与问答均可开关） */
  enabled: boolean;
  sources: LiteratureSource[];
}

export type ChatMode = 'consultation' | 'freeChat';

/** 结构化患者表单（按对话隔离，避免串到其他会话） */
export interface PatientFormSnapshot {
  age: string;
  sex: string;
  surgery: string;
  diagnosis: string;
  comorbidities: string;
  medications: string;
  labs: string;
  notes: string;
}

export interface Conversation {
  id: string;
  title: string;
  mode: ChatMode;
  messages: ChatMessage[];
  /** 该对话绑定的患者表单；缺省表示无表单 */
  patientForm?: PatientFormSnapshot;
  createdAt: number;
  updatedAt: number;
}

/** OpenAI 兼容的多模态 content 块 */
export type ApiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'low' | 'high' | 'original' | 'auto' } };

export type ApiMessage = {
  role: string;
  content: string | ApiContentPart[];
};
