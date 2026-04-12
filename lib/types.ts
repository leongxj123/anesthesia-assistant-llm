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

export interface ChatMessage {
  id: string;
  role: 'system' | 'user' | 'assistant';
  content: string;
  citations?: Citation[];
  reasoning?: string;
  timestamp: number;
}

export interface Citation {
  title: string;
  link: string;
  date?: string;
  authors?: string[];
  source?: 'pubmed' | 'metaso';
  journal?: string;
  pmid?: string;
}

export type LiteratureSource = 'pubmed' | 'metaso';

export interface LiteratureConfig {
  enabled: boolean;
  sources: LiteratureSource[];
}

export type ChatMode = 'consultation' | 'freeChat';

export interface Conversation {
  id: string;
  title: string;
  mode: ChatMode;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}
