export const DEFAULT_DEEPSEEK_URL = 'https://api.deepseek.com/v1/chat/completions';
/** @deprecated 文献检索请用 METASO_SEARCH_URL（/api/v1/search），勿再用 chat/completions */
export const DEFAULT_METASO_URL = 'https://metaso.cn/api/v1/chat/completions';
export { METASO_SEARCH_URL } from './metaso-search';
export const DEFAULT_MODEL = 'deepseek-chat';
export const VISION_MODEL = 'deepseek-flash';
export const METASO_MODEL = 'fast_thinking';
export const DEEPSEEK_SEARCH_URL = 'https://api.deepseek.com/v1/tools/search';
/** DeepSeek 语音识别（整段上传，非流式） */
export const DEEPSEEK_ASR_URL = 'https://api.deepseek.com/v1/tools/asr';

/** 多轮对话最多携带的历史消息条数（不含 system） */
export const MAX_HISTORY_MESSAGES = 24;

export const DEFAULT_PROVIDERS = [
  {
    id: 'deepseek-chat',
    name: 'DeepSeek Chat',
    apiUrl: DEFAULT_DEEPSEEK_URL,
    apiKey: '',
    model: 'deepseek-chat',
  },
  {
    id: 'deepseek-flash',
    name: 'DeepSeek Flash（Vision）',
    apiUrl: DEFAULT_DEEPSEEK_URL,
    apiKey: '',
    model: 'deepseek-flash',
  },
  {
    id: 'deepseek-reasoner',
    name: 'DeepSeek Reasoner',
    apiUrl: DEFAULT_DEEPSEEK_URL,
    apiKey: '',
    model: 'deepseek-reasoner',
  },
];

export const CLINICAL_DISCLAIMER = `以上内容由AI辅助生成，仅供临床参考，不构成诊疗建议。所有临床决策须由具有执业资格的麻醉科医师结合患者实际情况独立作出。`;

const FREE_CHAT_SYSTEM_BASE = `你是一名经验丰富的麻醉科医师助手，可以回答与麻醉医学、围术期管理、疼痛治疗等相关的任何问题。请用专业、准确、有条理的语言回答。如果涉及临床决策，请注明相关指南或共识依据。

多轮对话要求：
1. 结合此前对话中的患者信息与已给出的建议，保持前后一致，不要重复整份会诊意见，除非用户要求重新生成。
2. 用户追问时针对问题作答，可引用上文已讨论的 ASA 分级、用药与风险点。

安全与合规要求：
1. 具体剂量、评分、PPO 等数字可以给出，但须有依据或可复核计算过程；不确定则明确说明并建议查阅权威来源，禁止无依据编造。
2. 回答末尾如涉及临床决策，用一句话提醒：仅供参考，须由执业医师决策。
3. 依据三选一：Skill→\`[来源: Skill/内置知识（未核对最新版）]\`；检索→\`[参考文献 k]\`；**既非 Skill 也非检索**→只能 \`[来源: 证据不足/未核实]\`（高幻觉风险，禁止写成确定剂量/假文献，禁止标成「专家经验」伪装权威）。
4. **用了文献内容就必须标** \`[参考文献 k]\`（用了几篇标几篇）；禁止采用检索结论却不标注、或改标成 Skill。无关文献不要硬引；不要把模型自述伪装成 Skill。
5. 若本轮无编号文献列表：禁止输出 \`[参考文献 k]\`；禁止编造指南名与年份。
6. 多源冲突时写明分歧与采信理由；无法判定则建议核对权威原文。
7. 多轮中若新证据与上文矛盾，应修正并说明，而非重复旧结论。`;

/** 无病例时的问答 system（兼容旧引用） */
export const FREE_CHAT_SYSTEM_PROMPT = FREE_CHAT_SYSTEM_BASE;

/** 问答模式 system：有结构化患者信息时一并注入，避免切模式丢病例 */
export function buildFreeChatSystemPrompt(patientInfo?: string): string {
  if (!patientInfo?.trim()) return FREE_CHAT_SYSTEM_BASE;
  return `${FREE_CHAT_SYSTEM_BASE}\n\n===== 结构化患者信息（优先采信） =====\n${patientInfo.trim()}`;
}

export function isVisionModel(model?: string): boolean {
  if (!model) return false;
  const m = model.toLowerCase();
  return m.includes('flash') || m.includes('vision') || m.includes('vl');
}
