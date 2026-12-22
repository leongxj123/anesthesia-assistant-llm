import type { ToolCall } from './agent-tools';
import { explicitlyDeclinesSearch } from './query-intent';
import { pubmedTermMap } from './relevance-filter';
import type { LiteratureSource } from './types';

// 只能将词表常量发给检索服务。buildPubMedQuery 在没有命中时会返回原始输入，不能用在这里。
const terms: Record<string, string> = {
  ...pubmedTermMap,
  '心房颤动': 'atrial fibrillation',
  '肺癌': 'lung cancer',
  '肺功能': 'pulmonary function',
  '华法林': 'warfarin',
  '肾上腺切除': 'adrenalectomy',
  '腹腔镜': 'laparoscopy',
  '冠脉支架': 'coronary stent',
  '抗血小板': 'antiplatelet',
  '阿司匹林': 'aspirin',
  '氯吡格雷': 'clopidogrel',
  '利伐沙班': 'rivaroxaban',
  '阿哌沙班': 'apixaban',
  '肝素': 'heparin',
  '睡眠呼吸暂停': 'sleep apnea',
  '椎管内麻醉': 'neuraxial anesthesia',
  '硬膜外麻醉': 'epidural anesthesia',
  '神经阻滞': 'nerve block',
  '日间手术': 'ambulatory surgery',
  '术后镇痛': 'postoperative analgesia',
  '术后恶心呕吐': 'postoperative nausea and vomiting',
  'PONV': 'postoperative nausea and vomiting',
};
// 年龄类别、无法区分镜种的“腔镜”等不能单独确定检索方向。
const excluded = new Set(['高龄', '老年', '腔镜']);
const procedures = new Set(['髋关节', '髋置换', '胸腔镜', '腹腔镜', '剖宫产', '肺叶', '肾上腺切除', '单肺通气']);
const medication = new Set(['华法林', '阿司匹林', '氯吡格雷', '利伐沙班', '阿哌沙班', '肝素']);

function medicalTopics(text: string) {
  const input = text.normalize('NFKC').toLowerCase()
    .replace(/(?:否认|排除|无(?!法|创|痛|症状)|\b(?:no (?:history of )?|denies ))[^，,。；;\n]{0,80}/g, ' ');
  const matches = Object.entries(terms).flatMap(([zh, en]) => {
    if (excluded.has(zh)) return [];
    const position = input.search(new RegExp(`(?:${/^[A-Z]+$/.test(zh) ? '\\b' + zh + '\\b' : zh}|\\b${en}\\b)`, 'i'));
    return position < 0 ? [] : [{ zh, en, position }];
  });
  return matches.sort((a, b) => a.position - b.position);
}

/** 最多两个固定主题，不发送原始句子、病历字段、数值或身份信息。没有匹配时不泛搜。 */
export function topicSearchCalls(userInput: string, context: string, sources: LiteratureSource[]): ToolCall[] {
  if (!sources.length || explicitlyDeclinesSearch(userInput)) return [];
  let hits = medicalTopics(userInput);
  if (!hits.length) {
    // 仅补充表单与用户给出的背景，不能让助手先前推测的疾病成为新检索主题。
    const background = context.split(/(?=^\[(?:最初资料|用户|助手)\])/m)
      .filter(part => !part.startsWith('[助手]')).join('\n');
    hits = medicalTopics(background);
  }
  const specificProcedure = hits.find(term => procedures.has(term.zh) && !term.zh.endsWith('腔镜'));
  // 肺叶切除病例中，肺部合并症常比肿瘤名称更能限定术前评估的主题。
  const primary = (specificProcedure?.zh === '肺叶' && hits.find(term => ['COPD', 'asthma'].includes(term.en))) ||
    hits.find(term => !procedures.has(term.zh)) || hits[0];
  if (!primary) return [];
  const secondary = hits.find(term => medication.has(term.zh) && term.en !== primary.en)
    || (specificProcedure && specificProcedure.en !== primary.en ? specificProcedure : undefined)
    || hits.find(term => procedures.has(term.zh) && term.en !== primary.en);
  const keywords = secondary ? primary.zh + ' ' + secondary.zh : primary.zh;
  const topics = secondary ? [primary.en, secondary.en] : [primary.en];
  const english = topics.map(term => '(' + term + ')').join(' AND ') + ' AND (perioperative OR anesthesia OR surgery)';
  const queries: Record<LiteratureSource, [string, string]> = {
    pubmed: ['pubmed_search', english],
    // 学术库纯中文查询常只带万方、维普等搜索页，使用英文主题增加可直接定位的文献。
    metaso: ['metaso_scholar_search', topics.join(' ') + ' perioperative management'],
    deepseek: ['deepseek_web_search', keywords + ' 围术期 麻醉 指南 共识'],
  };
  return [...new Set(sources)].flatMap(source => {
    if (!Object.hasOwn(queries, source)) return [];
    const [name, query] = queries[source];
    return [{ id: 'topic-' + source, type: 'function', function: { name, arguments: JSON.stringify({ query }) } }];
  });
}
