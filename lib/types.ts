export interface APIProvider {
  id: string;
  name: string;
  apiUrl: string;
  apiKey: string;
  model: string;
}

/** 秘塔 /api/v1/search 的 scope */
export type MetasoScope = 'scholar' | 'document' | 'image' | 'video';

export interface AppSettings {
  providers: APIProvider[];
  activeProviderId: string;
  patientInfo: string;
  metasoApiKey?: string;
  /**
   * 秘塔检索范围（学术/文库/图片/视频）。缺省学术+文库。
   */
  metasoScopes?: MetasoScope[];
  /**
   * 回复前事实/数字复核（默认开启）。
   * 正文生成结束后可扫描证据缺口，再由低温模型提出问题。正文保留原稿。
   */
  replyFactCheckEnabled?: boolean;
}

export interface MessageImage {
  name: string;
  dataUrl: string;
}

export interface MessageFactCheckMeta {
  /** revised = 发现待核对问题（正文保留原稿并划线） */
  status: 'ok' | 'revised' | 'incomplete';
  note?: string;
  issues: Array<{ quote?: string; anchor?: string; what: string; action: string }>;
}

/** 一条正文主张与一篇文献的核对结果。页码来自 PDF 解析器，编号始终绑定该条回复。 */
export interface EvidenceCheck {
  ref: number;
  claim: string;
  status: 'direct' | 'partial' | 'excerpt' | 'conflict' | 'unknown';
  basis: 'pdf' | 'abstract' | 'snippet' | 'none';
  quote?: string;
  page?: number;
  section?: string;
  /** 只有程序核对了同一文件、同一页及独立识图返回的引句才设为 matched。 */
  visual?: 'matched' | 'unconfirmed' | 'unavailable';
  reason: string;
}

export interface ChatMessage {
  id: string;
  role: 'system' | 'user' | 'assistant';
  content: string;
  /** Vision 原图（仅 user）；多轮时一并回传给 deepseek-flash */
  images?: MessageImage[];
  citations?: Citation[];
  evidenceChecks?: EvidenceCheck[];
  evidenceNotices?: string[];
  /** 仅供复核，序号紧接正文引用，不因正文未引用而丢弃。 */
  reviewCitations?: Citation[];
  generation?: 'streaming' | 'interrupted' | 'stopped';
  generationError?: string;
  retrievalWarnings?: string[];
  /** 初次检索的实际调用情况。手动补查结果不参与原文引用编号。 */
  retrieval?: SourceReport[];
  /** 仅在初检实际切换到医学主题检索时保存。本地生成，无上游错误正文。 */
  retrievalFallbackReason?: string;
  /** 该轮检索使用的表单背景，不含年龄、性别、检验和备注，不随其后编辑改变。 */
  searchContext?: string;
  /**
   * 秘塔图片/视频等多媒体（不参与正文参考文献编号裁剪；供证据不足预览旁路展示）
   */
  mediaCitations?: Citation[];
  reasoning?: string;
  /** 回复前事实/数字复核结果（仅展示用） */
  factCheck?: MessageFactCheckMeta;
  timestamp: number;
}

export interface Citation {
  title: string;
  link: string;
  pdfUrl?: string;
  pdfTitle?: string;
  excerptOmitted?: boolean;
  pdfStatus?: 'read' | 'partial' | 'unavailable' | 'mismatch';
  date?: string;
  authors?: string[];
  source?: 'pubmed' | 'metaso' | 'deepseek';
  /** 秘塔子类型（学术/文库/图片/视频） */
  metasoScope?: MetasoScope;
  /** 视频封面 / 图片缩略图（多媒体预览） */
  thumbnailUrl?: string;
  journal?: string;
  pmid?: string;
  doi?: string;
  publicationTypes?: string[];
  abstract?: string;
  snippet?: string;
  /** 已按这一条链接专门提取的正文节选。仍按摘录核对。 */
  pageExcerpt?: boolean;
}

export type LiteratureSource = 'pubmed' | 'metaso' | 'deepseek';

export interface SourceReport {
  source: LiteratureSource;
  status: 'unused' | 'failed' | 'partial' | 'done';
  count: number;
  followUp?: { citations: Citation[]; partial: boolean; fallbackReason?: string };
}

/** 来源权重（1–10）：相关度接近时优先高权重源 */
export type SourceWeights = Record<LiteratureSource, number>;

export interface LiteratureConfig {
  /** 是否开启联网/文献检索（会诊与问答均可开关） */
  enabled: boolean;
  sources: LiteratureSource[];
  /** 可选；缺省按秘塔 > PubMed > DeepSeek */
  sourceWeights?: SourceWeights;
  /** 秘塔开启时使用的检索范围；缺省跟设置页 */
  metasoScopes?: MetasoScope[];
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
  /** 重生成或编辑时保留原对话，指向上一版本。 */
  versionOf?: string;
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
