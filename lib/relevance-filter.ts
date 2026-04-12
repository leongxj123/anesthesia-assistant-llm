import { Citation } from './types';

/**
 * Medical term mapping: Chinese terms → related Chinese & English keywords
 * Used for both relevance scoring and PubMed query construction
 */
const MEDICAL_TERM_MAP: Record<string, string[]> = {
  // Diagnoses
  '高血压': ['高血压', '血压', 'hypertension', 'blood pressure'],
  '糖尿病': ['糖尿病', '血糖', '胰岛素', 'diabetes', 'insulin', 'glucose'],
  '冠心病': ['冠心病', '冠脉', '心肌梗', '支架', 'coronary', 'CAD', 'stent'],
  '心衰': ['心衰', '心力衰竭', '射血分数', 'heart failure', 'LVEF', 'HFrEF'],
  '房颤': ['房颤', '心房颤动', 'atrial fibrillation', 'AF'],
  'COPD': ['COPD', '慢阻肺', '慢性阻塞', '肺功能', 'chronic obstructive', 'pulmonary'],
  '慢阻肺': ['COPD', '慢阻肺', '慢性阻塞', '肺功能', 'chronic obstructive', 'pulmonary'],
  '哮喘': ['哮喘', '支气管痉挛', 'asthma', 'bronchospasm'],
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

  // Procedures
  '手术': ['手术', '术', 'surgery', 'operation', 'surgical'],
  '切除': ['切除', '切除术', 'resection', 'excision', '-ectomy'],
  '置换': ['置换', 'replacement', 'arthroplasty'],
  '腔镜': ['腔镜', '腹腔镜', '胸腔镜', 'laparoscop', 'thoracoscop'],
  '剖宫产': ['剖宫产', '剖腹产', 'cesarean', 'C-section'],
  '骨折': ['骨折', 'fracture'],

  // General anesthesia terms (always relevant)
  '麻醉': ['麻醉', 'anesthesia', 'anaesthesia', 'anesthetic'],
  '围术期': ['围术期', 'perioperative'],
  '术前': ['术前', 'preoperative'],
  '术后': ['术后', 'postoperative'],
  '气管插管': ['气管插管', '插管', 'intubation', 'airway'],
  '镇痛': ['镇痛', 'analgesia', 'pain management'],
};

/**
 * Extract key medical terms from user input.
 * Returns a flat list of all related terms (Chinese + English) for matching.
 */
export function extractQueryTerms(userInput: string): string[] {
  const terms: string[] = [];
  const inputLower = userInput.toLowerCase();

  for (const [key, relatedTerms] of Object.entries(MEDICAL_TERM_MAP)) {
    if (inputLower.includes(key.toLowerCase()) || inputLower.includes(key)) {
      terms.push(...relatedTerms);
    }
  }

  // Also extract raw Chinese characters (2+ char segments) as fallback
  const chineseSegments = userInput.match(/[\u4e00-\u9fa5]{2,}/g) || [];
  terms.push(...chineseSegments);

  return [...new Set(terms)];
}

/**
 * Score a citation's relevance to the query terms.
 * Returns a score from 0 (irrelevant) to higher (more relevant).
 */
function scoreCitation(citation: Citation, queryTerms: string[]): number {
  const titleLower = (citation.title || '').toLowerCase();
  const journalLower = (citation.journal || '').toLowerCase();
  const combined = titleLower + ' ' + journalLower;

  let score = 0;
  for (const term of queryTerms) {
    const termLower = term.toLowerCase();
    if (combined.includes(termLower)) {
      // Longer terms are more specific = higher weight
      score += Math.max(1, term.length / 2);
    }
  }

  // Bonus for anesthesia-related citations (always somewhat relevant)
  const anesthesiaTerms = ['麻醉', 'anesthesia', 'anaesthesia', 'perioperative', '围术期', '术前', '术后'];
  for (const t of anesthesiaTerms) {
    if (combined.includes(t.toLowerCase())) {
      score += 2;
      break;
    }
  }

  return score;
}

/**
 * Filter citations to keep only relevant ones.
 * - Scores each citation against query terms
 * - Removes those with score = 0 (no keyword overlap at all)
 * - Sorts by relevance score descending
 * - Limits to maxCount
 */
export function filterRelevantCitations(
  citations: Citation[],
  userInput: string,
  maxCount: number = 10
): Citation[] {
  const queryTerms = extractQueryTerms(userInput);

  // If we couldn't extract any terms, don't filter (fallback)
  if (queryTerms.length === 0) {
    return citations.slice(0, maxCount);
  }

  const scored = citations.map((c) => ({
    citation: c,
    score: scoreCitation(c, queryTerms),
  }));

  // Filter out zero-score (completely irrelevant) citations
  const relevant = scored.filter((s) => s.score > 0);

  // Sort by score descending
  relevant.sort((a, b) => b.score - a.score);

  return relevant.slice(0, maxCount).map((s) => s.citation);
}

/**
 * Build a PubMed-friendly English search query from Chinese medical input.
 * Extracts recognized medical terms and translates to English equivalents.
 */
export function buildPubMedQuery(userInput: string): string {
  const englishTerms: string[] = [];
  const inputLower = userInput.toLowerCase();

  // Map of Chinese terms to preferred PubMed search terms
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
    '手术': 'surgery',
    '切除': 'resection',
    '置换': 'replacement',
    '腔镜': 'laparoscopic',
    '剖宫产': 'cesarean section',
    '骨折': 'fracture',
    '老年': 'elderly',
    '高龄': 'elderly',
  };

  for (const [chinese, english] of Object.entries(pubmedTermMap)) {
    if (inputLower.includes(chinese.toLowerCase()) || userInput.includes(chinese)) {
      englishTerms.push(english);
    }
  }

  // Always add anesthesia context
  if (englishTerms.length > 0) {
    englishTerms.push('anesthesia perioperative');
  }

  // Fallback: if nothing matched, return the original (trimmed)
  if (englishTerms.length === 0) {
    return userInput.slice(0, 200);
  }

  return englishTerms.join(' ');
}
