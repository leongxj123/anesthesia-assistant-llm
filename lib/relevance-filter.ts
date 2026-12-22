import { Citation, SourceWeights } from './types';
import { dedupeCitationsByUrl, isJunkCitation } from './citation-quality';
import { isWithdrawal, publicationPriority } from './citation-provenance';
import {
  DEFAULT_SOURCE_WEIGHTS,
  SOURCE_WEIGHT_TIE_EPS,
  normalizeSourceWeights,
  sourceWeightOf,
} from './source-weights';

const PONV_TERMS = ['术后恶心呕吐', '术后恶心和呕吐', 'PONV', 'postoperative nausea and vomiting'];

/**
 * Medical term mapping: Chinese terms → related Chinese & English keywords
 * Used for both relevance scoring and PubMed query construction
 */
const MEDICAL_TERM_MAP: Record<string, string[]> = {
  ...Object.fromEntries(PONV_TERMS.map((term) => [term, PONV_TERMS])),
  '高血压': ['高血压', '血压', 'hypertension', 'blood pressure'],
  '糖尿病': ['糖尿病', '血糖', '胰岛素', 'diabetes', 'insulin', 'glucose'],
  '冠心病': ['冠心病', '冠脉', '心肌梗', '支架', 'coronary', 'CAD', 'stent'],
  '心衰': ['心衰', '心力衰竭', '射血分数', 'heart failure', 'LVEF', 'HFrEF'],
  '房颤': ['房颤', '心房颤动', 'atrial fibrillation', 'AF'],
  'COPD': ['COPD', '慢阻肺', '慢性阻塞', '肺功能', 'chronic obstructive', 'pulmonary', 'FEV1', 'DLCO'],
  '慢阻肺': ['COPD', '慢阻肺', '慢性阻塞', '肺功能', 'chronic obstructive', 'pulmonary', 'FEV1', 'DLCO'],
  '哮喘': ['哮喘', '支气管痉挛', 'asthma', 'bronchospasm'],
  '肺癌': ['肺癌', 'lung cancer', 'pulmonary resection', 'lobectomy', '肺叶'],
  '肺叶': ['肺叶', 'lobectomy', 'lung resection', 'pulmonary resection'],
  '脑梗': ['脑梗', '脑卒中', '脑缺血', 'stroke', 'cerebral infarction'],
  '肝硬化': ['肝硬化', '肝功能', 'cirrhosis', 'liver'],
  '肾功能不全': ['肾功能', '透析', '肌酐', 'renal', 'kidney', 'CKD', 'dialysis'],
  '甲亢': ['甲亢', '甲状腺功能亢进', '甲状腺', 'hyperthyroidism', 'thyroid'],
  '甲减': ['甲减', '甲状腺功能减退', 'hypothyroidism', 'thyroid'],
  '嗜铬细胞瘤': ['嗜铬细胞瘤', '肾上腺', '儿茶酚胺', 'pheochromocytoma', 'adrenal', 'catecholamine'],
  '肺栓塞': ['肺栓塞', '血栓', 'pulmonary embolism', 'PE', 'thromboembolism'],
  '深静脉血栓': ['深静脉血栓', 'DVT', 'deep vein thrombosis'],
  '主动脉夹层': ['主动脉夹层', 'aortic dissection'],
  '贫血': ['贫血', '血红蛋白', 'anemia', 'hemoglobin'],
  '血小板减少': ['血小板', 'thrombocytopenia', 'platelet'],
  '凝血': ['凝血', '出血', 'coagulation', 'bleeding', 'hemostasis'],
  '抗凝': ['抗凝', 'anticoagulation', 'anticoagulant', 'warfarin', '肝素', 'DOAC'],
  '华法林': ['华法林', 'warfarin', 'INR', '抗凝', 'anticoagulation', 'VKA'],
  '髋关节': ['髋关节', '髋置换', '全髋', 'hip arthroplasty', 'THA', 'hip replacement'],
  '抗血小板': ['抗血小板', 'antiplatelet', 'aspirin', 'clopidogrel', 'DAPT'],
  '肥胖': ['肥胖', 'BMI', 'obesity', 'obese'],
  '困难气道': ['困难气道', '气管插管', 'difficult airway', 'intubation'],
  '过敏': ['过敏', '变态反应', 'allergy', 'anaphylaxis'],
  '帕金森': ['帕金森', 'Parkinson'],
  '癫痫': ['癫痫', 'epilepsy', 'seizure'],
  '重症肌无力': ['重症肌无力', 'myasthenia gravis'],
  '肺动脉高压': ['肺动脉高压', '肺高压', 'pulmonary hypertension'],
  '心包积液': ['心包积液', '心包', 'pericardial effusion'],
  '前置胎盘': ['前置胎盘', 'placenta previa'],
  '胰腺炎': ['胰腺炎', '胰腺', 'pancreatitis'],
  '肺结核': ['肺结核', '结核', 'tuberculosis', 'TB'],
  '气胸': ['气胸', 'pneumothorax'],
  '红斑狼疮': ['红斑狼疮', '狼疮', 'SLE', 'lupus'],
  '强直性脊柱炎': ['强直性脊柱炎', '强直', 'ankylosing spondylitis'],
  '腔镜': ['腔镜', '腹腔镜', '胸腔镜', 'laparoscop', 'thoracoscop'],
  '胸腔镜': ['胸腔镜', 'VATS', 'thoracoscop'],
  '剖宫产': ['剖宫产', '剖腹产', 'cesarean', 'C-section'],
  '骨折': ['骨折', 'fracture'],
  '麻醉': ['麻醉', 'anesthesia', 'anaesthesia', 'anesthetic'],
  '围术期': ['围术期', 'perioperative'],
  '术前': ['术前', 'preoperative'],
  '术后': ['术后', 'postoperative', 'PPC', 'pulmonary complication'],
  '气管插管': ['气管插管', '插管', 'intubation', 'airway'],
  '镇痛': ['镇痛', 'analgesia', 'pain management'],
  '死亡率': ['死亡率', 'mortality'],
  '单肺通气': ['单肺通气', 'OLV', 'one-lung'],
  '肺功能': ['肺功能', 'FEV1', 'FVC', 'DLCO', 'spirometry', 'pulmonary function'],
};

/** 泛化词：单独命中不足以证明相关 */
const GENERIC_TERMS = new Set(
  [
    '手术',
    '术',
    'surgery',
    'operation',
    'surgical',
    '麻醉',
    'anesthesia',
    'anaesthesia',
    'anesthetic',
    '围术期',
    'perioperative',
    '术前',
    'preoperative',
    '术后',
    'postoperative',
    '切除',
    'resection',
    'excision',
    '-ectomy',
  ].map((t) => t.toLowerCase())
);

const COMMON_WORDS = new Set([
  'and', 'the', 'with', 'from', 'for', 'not', 'into', 'how', 'what', 'can', 'are', 'was',
  'may', 'risk', 'review', 'patients', 'patient', 'management', 'guidelines', 'guideline',
  'mesh', 'tiab', 'title', 'abstract', 'terms', 'all', 'fields', 'which', 'this', 'that',
  '患者', '指南', '文献', '综述', '共识', '风险', '评估', '建议', '需要', '治疗', '请问', '如何',
]);

export function extractQueryTerms(userInput: string): string[] {
  const terms = new Set<string>();
  const inputLower = userInput.toLowerCase();

  for (const [key, relatedTerms] of Object.entries(MEDICAL_TERM_MAP)) {
    if (inputLower.includes(key.toLowerCase())) {
      for (const term of relatedTerms) terms.add(term.toLowerCase());
    }
  }

  // 英文检索词与缩写也参与筛选，避免仅英文提问的候选文献被整批清空。
  const tokens = userInput.match(/[\u4e00-\u9fa5]{2,}|[A-Za-z][A-Za-z0-9-]+/g) || [];
  for (const raw of tokens) {
    const term = raw.toLowerCase();
    if (COMMON_WORDS.has(term) || /^[a-z]{2}$/.test(raw)) continue;
    terms.add(term);
  }
  return [...terms];
}

export function containsSearchTerm(text: string, term: string): boolean {
  if (!text.includes(term)) return false;
  // AF、PE、INR 等不能命中 safety、perioperative、inquiry 中的子串。
  if (/^[a-z0-9]{2,4}$/.test(term)) {
    return new RegExp('\\b' + term + '\\b').test(text);
  }
  return true;
}

/** 主题错配硬拒绝：查询未涉及该领域时丢弃 */
function isHardTopicMismatch(citation: Citation, userInput: string): boolean {
  // 仅标题中的明确错配才能硬拒绝。摘要包含对照组或排除条件时不应误删。
  const blob = citation.title.toLowerCase();
  const q = userInput.toLowerCase();

  const checks: Array<{ inCite: RegExp; inQuery: RegExp }> = [
    { inCite: /abdominal surgery|腹部手术|腹腔手术/, inQuery: /腹|腹腔|胃|肠|胆|阑尾|abdominal|laparoscop/ },
    {
      inCite: /plastic and reconstructive|整形|美容外科/,
      inQuery: /整形|重建外科|plastic/,
    },
    {
      inCite: /antiplatelet|anticoagulan|\bdapt\b|抗血小板|抗凝治疗|抗栓/,
      inQuery: /抗血小板|抗凝|抗栓|双抗|阿司匹林|氯吡格雷|华法林|支架|dapt|anticoag|antiplatelet|warfarin|aspirin|clopidogrel|\bdoac\b|atrial fibrillation|房颤/,
    },
    {
      inCite: /obstructive sleep apnea|\bosa\b|睡眠呼吸暂停/,
      inQuery: /睡眠呼吸|\bosa\b|sleep apn(?:o)?ea|打鼾|气道/,
    },
    {
      inCite: /vascular surgery|血管外科|endovaskulären gefäßeingriffen/,
      inQuery: /血管外科|动脉瘤|搭桥|vascular|血管腔内/,
    },
    {
      inCite: /interventional pain|介入疼痛|asipp/,
      inQuery: /疼痛介入|神经阻滞|asipp|疼痛科/,
    },
    {
      inCite: /病历书写|文书规范|书写规范|日间手术病历|documentation.*(format|writing)|病历.*专家共识/,
      inQuery: /病历|文书|书写规范|归档格式/,
    },
  ];

  for (const { inCite, inQuery } of checks) {
    if (inCite.test(blob) && !inQuery.test(q)) return true;
  }
  return false;
}

function scoreCitation(citation: Citation, queryTerms: string[]): number {
  const titleLower = (citation.title || '').toLowerCase();
  const snippetLower = (citation.abstract || citation.snippet || '').toLowerCase();
  const combined = titleLower + ' ' + snippetLower;

  let score = 0;
  let specificHits = 0;

  for (const term of queryTerms) {
    const termLower = term.toLowerCase();
    if (!containsSearchTerm(combined, termLower)) continue;
    if (GENERIC_TERMS.has(termLower)) {
      score += 0.35;
    } else {
      score += Math.min(5, Math.max(1.5, term.length / 2));
      specificHits += 1;
    }
  }

  if (specificHits === 0) return 0;
  if (
    /麻醉|anesthesia|anaesthesia|perioperative|围术期|肺保护|one-lung|\bolv\b|\bppc\b/.test(combined)
  ) {
    score += 1.5;
  }

  // 只有主题命中后才比较资料完整性，避免单靠类型、期刊名或年份入选。
  if (citation.abstract?.trim()) score += 0.8;

  return score;
}

/**
 * Filter citations to keep only relevant ones.
 * 相关度接近时按来源权重决胜（默认秘塔 > PubMed > DeepSeek，可传入自定义权重）。
 */
export function filterRelevantCitations(
  citations: Citation[],
  userInput: string,
  maxCount: number = 10,
  sourceWeights?: Partial<SourceWeights> | null
): Citation[] {
  const weights = normalizeSourceWeights(sourceWeights ?? DEFAULT_SOURCE_WEIGHTS);
  const queryTerms = extractQueryTerms(userInput);
  const cleaned = dedupeCitationsByUrl(citations.filter((c) => !isJunkCitation(c)));

  // 抽不出检索词时无法做相关度门控：fail-closed，避免弱相关文献冒充「已引用」
  if (queryTerms.length === 0) {
    return [];
  }

  const scored = cleaned
    .filter((c) => !isWithdrawal(c) && !isHardTopicMismatch(c, userInput))
    .map((c) => ({
      citation: c,
      score: scoreCitation(c, queryTerms),
      priority: publicationPriority(c),
      weight: sourceWeightOf(c.source, weights),
    }));

  // 至少要有一定特异命中；纯泛化词命中会被挡掉
  const relevant = scored.filter((s) => s.score >= 1.5);
  relevant.sort((a, b) => {
    const diff = b.score + b.priority - (a.score + a.priority);
    if (Math.abs(diff) > SOURCE_WEIGHT_TIE_EPS) return diff;
    return b.weight - a.weight;
  });

  return relevant.slice(0, maxCount).map((s) => s.citation);
}

export function buildPubMedQuery(userInput: string): string {
  const englishTerms: string[] = [];
  const inputLower = userInput.toLowerCase();

  const pubmedTermMap: Record<string, string> = {
    '高血压': 'hypertension',
    '糖尿病': 'diabetes',
    '冠心病': 'coronary artery disease',
    '心衰': 'heart failure',
    '心力衰竭': 'heart failure',
    '房颤': 'atrial fibrillation',
    'COPD': 'COPD',
    '慢阻肺': 'COPD',
    '慢性阻塞性肺': 'COPD',
    '哮喘': 'asthma',
    '肺癌': 'lung cancer lobectomy',
    '肺叶': 'lobectomy',
    '脑梗': 'stroke',
    '脑卒中': 'stroke',
    '肝硬化': 'cirrhosis',
    '肾功能不全': 'renal insufficiency',
    '甲亢': 'hyperthyroidism',
    '甲减': 'hypothyroidism',
    '嗜铬细胞瘤': 'pheochromocytoma',
    '肺栓塞': 'pulmonary embolism',
    '深静脉血栓': 'deep vein thrombosis',
    '主动脉夹层': 'aortic dissection',
    '贫血': 'anemia',
    '血小板减少': 'thrombocytopenia',
    '华法林': 'warfarin perioperative',
    '抗凝': 'anticoagulation',
    '髋关节': 'hip arthroplasty',
    '髋置换': 'total hip arthroplasty',
    '肥胖': 'obesity',
    '困难气道': 'difficult airway',
    '帕金森': 'Parkinson',
    '癫痫': 'epilepsy',
    '重症肌无力': 'myasthenia gravis',
    '肺动脉高压': 'pulmonary hypertension',
    '心包积液': 'pericardial effusion',
    '前置胎盘': 'placenta previa',
    '胰腺炎': 'pancreatitis',
    '肺结核': 'tuberculosis',
    '气胸': 'pneumothorax',
    '红斑狼疮': 'systemic lupus erythematosus',
    '强直性脊柱炎': 'ankylosing spondylitis',
    '胸腔镜': 'VATS',
    '腔镜': 'thoracoscopic',
    '剖宫产': 'cesarean section',
    '骨折': 'fracture',
    '老年': 'elderly',
    '高龄': 'elderly',
    '肺功能': 'pulmonary function FEV1 DLCO',
    '单肺通气': 'one-lung ventilation',
  };

  for (const [chinese, english] of Object.entries(pubmedTermMap)) {
    if (inputLower.includes(chinese.toLowerCase()) || userInput.includes(chinese)) {
      englishTerms.push(english);
    }
  }

  if (englishTerms.length > 0) {
    englishTerms.push('anesthesia perioperative');
  }

  if (englishTerms.length === 0) {
    return userInput.slice(0, 200);
  }

  return englishTerms.join(' ');
}
