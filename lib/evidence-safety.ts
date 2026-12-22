/** 这些检查只能否决不确定的配对，不能代替模型或临床人员的语义审阅。 */
function plain(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[⟪⟫*\x60]/g, '')
    .replace(/(?<=\p{Script=Han})\s+(?=\p{Script=Han})/gu, '')
    .replace(/[‐‑‒–—−～]/g, '-')
    .replace(/(\d{4})\s*(?:年|[-/.])\s*0?(\d{1,2})(?:\s*(?:月|[-/.])\s*0?(\d{1,2})\s*日?)?月?(?!\d)/g,
      (_, year, month, day) => year + '年' + month + '月' + (day ? day + '日' : ''))
    .replace(/(?<=\d)\s*年/g, '年').replace(/\b((?:19|20)\d{2})年(?!\d)/g, '$1')
    .replace(/5\s*-?\s*(?:ht|羟色胺|羟基色胺)\s*-?\s*3(?!\d)/g, ' serotonin-iii ')
    .replace(/5\s*-?\s*(?:ht|羟色胺|羟基色胺)(?![a-z\d])/g, ' serotonin ')
    .replace(/微克|mcg|μg/g, 'ug').replace(/毫克/g, 'mg').replace(/毫升/g, 'ml')
    .replace(/公斤|千克/g, 'kg').replace(/小时|hours?\b|hrs?\b/g, 'h')
    .replace(/分钟|minutes?\b|mins?\b/g, 'min').replace(/days?\b|日/g, '天')
    .replace(/weeks?\b/g, '周').replace(/秒钟|seconds?\b/g, '秒')
    // 保留逐层分母，避免把 kg⁻¹·min⁻¹ 中的指数当成两组剂量。
    .replace(/[·⋅∙]\s*(kg|min|h|s)\s*\^?\s*-\s*1(?![\d.])/g, '/$1')
    .replace(/(\d)\s*%?\s*(?:[-~至到]|\bto\b)\s*(?=\d)/g, '$1~')
    .replace(/≤|不超过|至多|小于等于|不大于|at most\b|no more than\b/g, '<=')
    .replace(/≥|不少于|至少|大于等于|不小于|at least\b|no less than\b/g, '>=')
    .replace(/超过|大于|多于|more than\b|greater than\b/g, '>')
    .replace(/不足|小于|少于|低于|less than\b/g, '<');
}

const measurePattern = /(?:[<>]=?\s*)?\d+(?:\.\d+)?(?:\s*~\s*\d+(?:\.\d+)?)?(?:\s*(?:%|mmhg|mmol|meq|mg|ug|ng|ml|kg|min|iu|[guhl]\b|天|周|秒|岁|年|月|次|分|级|倍|例|单位|[abc]\b))?(?:\s*[/／]\s*(?:[a-z]+|天|次|周)){0,3}/gi;
const dose = /(?:mg|ug|ng|ml|mmol|meq|iu|单位|\dg)(?:\/|$)/i;

/** 分别记录数值及其时间方向。术后 6 h 内和预防用药 6 h 后不可互换。 */
function measures(text: string) {
  const cleaned = plain(text).replace(/^\s*(?:[-+]\s+|\d+[、)]|\d+\.(?!\d))\s*/, '');
  return Array.from(cleaned.matchAll(measurePattern), match => {
    const value = match[0].replace(/\s+/g, '');
    const before = cleaned.slice(Math.max(0, match.index - 20), match.index);
    const after = cleaned.slice(match.index + match[0].length).trimStart();
    if (/^\d/.test(value)) {
      if (/^(?:个|项)?(?:及|或)?以上/.test(after)) return '>=' + value;
      if (/^(?:个|项)?(?:及|或)?以下/.test(after)) return '<=' + value;
    }
    if (!/(?:\dh|\dmin|秒|天|周|月|年)$/.test(value)) return value;
    if (/^(?:以?内|之内)/.test(after) || /\bwithin\s*$/.test(before)) return 'within:' + value;
    // “for 24 h after surgery”是术后持续时长，“24 h after surgery”仍为时点。
    if (/\bfor\s*$/.test(before) && /^after (?:the )?(?:surgery|operation)\b/.test(after)) return value;
    if (/^(?:之?前|以前|\bbefore\b|\bprior to\b)/.test(after) || /\bbefore\s*$/.test(before)) return 'before:' + value;
    if (/^(?:之?后|以后|\bafter\b|\blater\b)/.test(after) || /\bafter\s*$/.test(before)) return 'after:' + value;
    return value;
  });
}

const routes: [RegExp, string][] = [
  [/静脉|静注|静滴|静推|\bi\.?v\.?\b|intravenous/i, '静脉途径'],
  [/口服|经口|\boral(?:ly)?\b|\bp\.?o\.?\b/i, '口服途径'],
  [/肌内|肌注|肌肉注射|intramuscular|\bi\.?m\.?\b/i, '肌内途径'],
  [/皮下|subcutaneous/i, '皮下途径'],
  [/硬膜外|epidural/i, '硬膜外途径'],
  [/鞘内|蛛网膜下|intrathecal/i, '鞘内途径'],
];

const absenceOfEvidence = /(?:无|没有|缺乏)(?:充分|确切|足够|明确|直接|可靠|有力)?证据|\b(?:no|insufficient|lack of) (?:direct |sufficient |clear )?evidence\b/i;

const conditions: [RegExp, string][] = [
  ...routes,
  [/诱导前|(?:before|prior to) (?:general )?(?:anesthesia |anaesthesia )?induction|pre[- ]?induction/i, '诱导前'],
  [/诱导后|after (?:anesthesia |anaesthesia )?induction|following induction|post[- ]?induction/i, '诱导后'],
  [/诱导时|at (?:the )?(?:anesthesia |anaesthesia )?induction/i, '诱导时'],
  [/术前|pre[- ]?operativ|before (?:the )?(?:surgery|operation)\b/i, '术前时间'],
  [/术后|post[- ]?operativ|after (?:the )?(?:surgery|operation)\b/i, '术后时间'],
  [/术毕|手术结束|术末|end of (?:the )?surgery/i, '手术结束时'],
  [/不推荐|不建议|不应|禁用|禁忌|避免|不得|不能|不宜|无效|无益|无显著|未能|未见|不优于|效果不佳|contraindicat|\bnot\b|\bno (?:benefit|effect|difference)|avoid\b/i, '否定或禁忌条件'],
  [absenceOfEvidence, '证据不足的限定'],
  [/(?:α|alpha)\s*(?:肾上腺素能)?(?:受体)?(?:拮抗剂|阻滞剂?|阻断剂?)(?:之?后|完成后)|\bafter (?:adequate )?(?:alpha|α)[- ](?:adrenergic )?blockade/i, '既往阻滞顺序'],
  [/充分(?:的)?\s*(?:α|alpha)\s*(?:受体)?(?:阻滞|阻断)|adequate (?:alpha|α)[- ](?:adrenergic )?blockade/i, '充分阻滞的前提'],
  [/强推荐|强烈推荐|推荐强度[:为]?\s*强|strong recommendation/i, '强推荐'],
  [/弱推荐|有条件推荐|推荐强度[:为]?\s*弱|weak recommendation|conditional recommendation/i, '弱推荐'],
  [/儿童|小儿|患儿|儿科|p[ae]+diatric|children/i, '儿童人群'],
  [/成人|成年人|\badults?\b/i, '成人范围'],
  [/老年|高龄|elderly|older adults/i, '年龄范围'],
  [/孕妇|妊娠|pregnan/i, '妊娠人群'],
  [/高危|高风险|high[- ]risk/i, '高危人群'],
  [/低危|低风险|low[- ]risk/i, '低危人群'],
  [/仅在|仅当|限于|只有|除非|前提下|无其他|没有其他|无替代|only if|only when|unless|if no (?:other|alternative)/i, '适用前提'],
  [/serotonin-iii/, '5-HT3 受体亚型'],
];

// 别名仅用于对齐原句，不进行剂量换算或药理推断。
const agents: RegExp[] = [
  /地塞米松|dexamethasone/, /昂丹司琼|恩丹西酮|ondansetron/,
  /格拉司琼|granisetron/, /帕洛诺司琼|palonosetron/, /托烷司琼|tropisetron/,
  /阿瑞匹坦|aprepitant/, /氟哌利多|droperidol/, /甲氧氯普胺|metoclopramide/,
  /丙泊酚|异丙酚|propofol/, /右美托咪定|dexmedetomidine/,
  /(?<!舒|瑞|阿)芬太尼|\bfentanyl\b/, /舒芬太尼|sufentanil/, /瑞芬太尼|remifentanil/,
  /肝素|\bheparin\b/, /华法林|warfarin/, /阿司匹林|aspirin/,
  /尼卡地平|nicardipine/, /艾司洛尔|esmolol/, /酚妥拉明|phentolamine/,
  /硝普钠|nitroprusside/, /硝酸甘油|nitroglycerin|glyceryl trinitrate/,
  /去甲肾上腺素|去甲基肾上腺素|norepinephrine|noradrenaline/,
  /(?<!去甲|去甲基)肾上腺素(?!能|受体)|\b(?:epinephrine|adrenaline)\b/,
  /酚苄明|phenoxybenzamine/, /美托洛尔|metoprolol/, /拉贝洛尔|labetalol/,
  /乌拉地尔|urapidil/, /硫酸镁|magnesium sulfate/, /氢化可的松|hydrocortisone/,
];

function missingAgent(claim: string, quote: string) {
  return agents.some(pattern => pattern.test(claim) && !pattern.test(quote));
}

function missingCombination(claim: string, quote: string) {
  const combination = /联合(?:使用|应用|给药|用药)?|联用|合用|同时使用|同时应用|in combination|combined with|co-?administ|together with|\bplus\b/i;
  return combination.test(claim) && !combination.test(quote);
}

// 剂量角色和给药方式不可互换。只在明确延续同一方案时让后续分句沿用药名。
const doseRoles = [
  /起始|初始|开始|首剂|\binitial(?:ly)?\b|\bstarting\b/,
  /负荷|\bloading\b/, /维持|\bmaintenance\b/,
  /上调|递增|增加|提高|可加|加量|\bincreas(?:e|ing|ed)\b/,
  /下调|递减|减少|减量|\bdecreas(?:e|ing|ed)\b/,
  /最大|上限|\bmax(?:imum)?\b/,
  /单次|一次性|\bsingle\b/, /静注|静脉注射|静推|\bbolus\b/,
  /泵注|泵入|输注|滴注|静滴|\binfusion\b/,
];

function continuesRegimen(clause: string) {
  // 省略药名时，剂量前只能是给药方式、间隔和剂量角色，不能夹杂其他药名或推测主语。
  const firstDose = Array.from(clause.matchAll(measurePattern)).find(m => dose.test(m[0].replace(/\s/g, '')));
  if (!firstDose) return false;
  const before = clause.slice(0, firstDose.index).replace(/\s+/g, '');
  return /^(?:每\d+(?:\.\d+)?(?:min|h|秒|天))?(?:可|应|以)?(?:单次|初始|起始|首剂|负荷|维持|最大|静脉|静注|泵注|输注|滴注|静滴|注射|静推|剂量|用量|增量|为|加|递增|提高){1,7}$/.test(before);
}

/** 对多剂量陈述逐分句绑定药物、剂量与途径。没有足够的锚点时不猜测对应关系。 */
function dosePairs(text: string) {
  const pairs: string[] = [];
  for (const group of text.split(/[、；;。！？!?\n]|\.(?=\s|$)|\band\b|以及|联合|与/)) {
    const single = agents.filter(re => re.test(group)).length === 1;
    let previous: number | undefined;
    for (const clause of group.split(/[，,]/)) {
      const labels = agents.flatMap((re, i) => re.test(clause) ? [i] : []);
      const values = measures(clause);
      const doses = values.filter(value => dose.test(value));
      if (!doses.length) {
        // 药理作用说明可穿插在药名与剂量之间。出现新用药动作或不明主语时切断关联。
        if (labels.length) previous = single ? labels[0] : undefined;
        else if (!/^\s*(?:扩张|收缩|增加|提高|有|具有|可使)[\p{Script=Han}]{1,26}$/u.test(clause)
          || /(?:使用|给予|给药|注射|用药|可选|换用|改用|联合|服用|加入)/.test(clause)) previous = undefined;
        continue;
      }
      if (labels.length === 0 && previous !== undefined && single && continuesRegimen(clause)) labels.push(previous);
      const delivery = routes.flatMap(([re, label]) => re.test(clause) ? [label] : []);
      if (labels.length !== 1 || doses.length !== 1 || delivery.length > 1) return [];
      const roles = doseRoles.flatMap((re, i) => re.test(clause) ? [i] : []);
      const intervals = values.filter(value => /(?:\dh|\dmin|秒|天|周)$/.test(value));
      pairs.push([labels[0], doses[0], delivery[0] || '', roles.join(','), intervals.join(',')].join(':'));
      previous = labels[0];
    }
  }
  return pairs;
}

/** 只接受原文同一局部、唯一出现的引句，且明确紧跟在对应章节标题之下。 */
function phaseHeading(quote: string, section?: string, source?: string) {
  if (!section || !source || !/^(?:(?:pre|post)[- ]?operative (?:management|care|monitoring)|术[前后](?:管理|处理|监护|监测))$/i.test(section)) return '';
  const index = source.indexOf(quote);
  if (index < 0 || source.lastIndexOf(quote) !== index) return '';
  const before = source.slice(0, index);
  const start = before.lastIndexOf(section);
  if (start < 0 || index - start > 240 || !/(?:^|\n)\s*(?:#{1,6}\s+)?$/.test(before.slice(0, start))) return '';
  const gap = before.slice(start + section.length);
  const otherPhase = /^(?:术前|pre)/i.test(section) ? /术后|post[- ]?operativ/i : /术前|pre[- ]?operativ/i;
  if (/#|\n\s*\n/.test(gap) || /术中|intra[- ]?operativ|during (?:the )?(?:surgery|operation)/i.test(gap + quote) ||
      otherPhase.test(gap + quote)) return '';
  return section;
}

export function unsupportedDetails(claim: string, quote: string, section?: string, source?: string): string | undefined {
  const a = plain(claim);
  const b = plain(quote);
  const available = measures(quote);
  const needed = measures(claim);
  const multi = available.filter(v => dose.test(v)).length > 1 || needed.filter(v => dose.test(v)).length > 1 ||
    agents.filter(re => re.test(b)).length > 1;
  for (const value of needed) {
    const index = available.indexOf(value);
    if (index < 0) return '引句未逐项对应正文中的数值、时间方向、单位、范围或等级，须核对原表及上下文。';
    available.splice(index, 1);
  }
  if (available.some(value => /^(?:[<>]|within:|after:|before:)|岁$/.test(value))) {
    return '引句中的阈值、人群限制或时间窗未在正文中明确对应。';
  }
  for (const [pattern, name] of conditions) {
    if (pattern.test(a) === pattern.test(b)) continue;
    if ((name === '术前时间' || name === '术后时间') && pattern.test(a) &&
      pattern.test(phaseHeading(quote, section, source))) continue;
    return '正文与引句中的“' + name + '”未能逐项对应，请核对上下文。';
  }
  if (missingAgent(a, b)) return '引句未能对应正文提到的具体药物，请核对药名和适用范围。';
  if (missingCombination(a, b)) return '引句未明确说明联合使用，须核对原文是否只列举了可选药物。';
  if (multi && needed.some(v => dose.test(v)) && a.replace(/\s/g, '') !== b.replace(/\s/g, '')) {
    const fromClaim = dosePairs(a);
    const fromQuote = dosePairs(b);
    if (!fromClaim.length || !fromQuote.length || fromClaim.some(pair => {
      const index = fromQuote.indexOf(pair);
      if (index < 0) return true;
      fromQuote.splice(index, 1);
      return false;
    })) {
      return '引句含多组用药信息，药物、剂量或给药途径未能逐项对应。';
    }
  }
}

function typography(text: string) {
  return text.replace(/[Ａ-Ｚａ-ｚ０-９，：；（）％．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[‐‑‒–—−]/g, '-').replace(/～/g, '~').replace(/µ/g, 'μ');
}

function compact(text: string) {
  return typography(text).replace(/\s/g, '');
}

/** 与原文位置对照，避免把小数后半、剂量分母、反向限定语裁掉。 */
function clipped(left: string, quote: string, right: string) {
  const before = typography(left).trimEnd();
  const after = typography(right).trimStart();
  const q = typography(quote).trim();
  if (/^\d/.test(q) && /(?:\d[.,]?|[<>≤≥=~]|[0-9%]\s*[-至到]|超过|小于|大于|不足|至少|至多|不超过)\s*$/.test(before)) return true;
  if (/[\d%]$/.test(q) && /^(?:\d|[.]\s*\d|[-~至到]\s*\d|%|mg|μg|ug|kg|ml|h\b|min\b|小时|分钟|以上|以下|之?[内前后])/i.test(after)) return true;
  if (/(?:mg|μg|ug|ml|kg|mcg|mmol|ng|iu|g|分钟|小时|\dh|\dmin)$/i.test(q) && /^(?:[/／]|[·⋅∙]\s*(?:kg|min|h|s)\b|之?[内前后]|以上|以下)/i.test(after)) return true;
  if (/(?:\bnot|\bno|\bnever|不|无|未|禁|勿|避免|不得|不宜|不应|不建议|不推荐|禁止)\s*$/i.test(before)) return true;
  if (/[a-z]$/i.test(left) && /^[a-z]/i.test(q) || /[a-z]$/i.test(q) && /^[a-z]/i.test(right)) return true;
  return false;
}

/** 仅宽容排版差异。返回原材料中的连续文字，不采用模型重写的文字。 */
export function originalQuote(text: string, value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 520) return;
  const wanted = compact(value);
  if (wanted.length < 8 || !/\p{L}/u.test(wanted)) return;
  const offsets: number[] = [];
  for (let i = 0; i < text.length; i++) if (!/\s/.test(text[i])) offsets.push(i);
  const start = compact(text).indexOf(wanted);
  if (start < 0) return;
  const left = offsets[start];
  const right = offsets[start + wanted.length - 1] + 1;
  const result = text.slice(left, right);
  if (!clipped(text.slice(0, left), result, text.slice(right))) return result;
}

const boundaryWarning = '引句边界可能遗漏限定条件、否定或数值，请核对同页完整句。';

/** 对完整原页而非检索小窗做二次检查，重复位置中任一处含歧义都不宣称完整支持。 */
export function quoteBoundaryIssue(pageText: string, quote: string): string | undefined {
  if (!quote.trim()) return boundaryWarning;
  const normalized = typography(pageText);
  const exact = normalized.includes(typography(quote)) ? typography(quote) : typography(originalQuote(pageText, quote) || '');
  if (!exact) return boundaryWarning;
  let start = normalized.indexOf(exact);
  if (start < 0) return boundaryWarning;
  while (start >= 0) {
    const end = start + exact.length;
    const left = normalized.slice(Math.max(0, start - 220), start);
    const right = normalized.slice(end, end + 180);
    if (clipped(left, exact, right)) return boundaryWarning;
    const prefix = left.split(/[。！？;!?]|\.(?=\s|$)/).at(-1) || '';
    const suffix = right.split(/[。！？;!?]|\.(?=\s|$)/)[0];
    if (measures(prefix).some(value => /^(?:[<>]|within:|after:|before:)|岁$/.test(value)) ||
        /危险因素|风险因素|高危|低危|高风险|低风险|过敏者|妊娠|无其他|无替代|when no|(?:high|low)[- ]risk/i.test(prefix)) return boundaryWarning;
    if (/(?:不应|禁止|不推荐|不建议|禁忌|不宜|不得|不适用|避免|若|除非|仅当|只有|仅限|前提下|对于|针对|患儿|儿童|成人|孕妇|高龄|老年|以下情况|\b(?:not|unless|except|only if|if|children|adults?|elderly)\b)/i.test(prefix)) return boundaryWarning;
    if (!/[。！？;!?.]\s*$/.test(exact) &&
        /^[，,:\s]*(?:但|仅限|者?除外|禁用|前提|除非|仅适用|不适用|不包括|unless\b|except\b|only if\b|provided that\b|but\b)/i.test(suffix)) return boundaryWarning;
    start = normalized.indexOf(exact, end);
  }
}

export function reasonReportsGap(reason: string, claim: string, quote: string) {
  // 仅在正文和引句均载明“缺乏证据”，且解释明确将其归于原文时，区分研究结论与本次核对失败。
  const check = absenceOfEvidence.test(claim) && absenceOfEvidence.test(quote)
    ? reason.replace(/(?:原文|引句|研究|文献)(?:中)?(?:明确|直接)?(?:指出|说明|表明|写明|显示|提到|认为)[：:“「\s]*缺乏(?:充分|确切|足够|明确|直接|可靠|有力)?证据/g, '')
    : reason;
  return /未(?:提|涉及|明确|在|覆盖|说明|包含|体现)|遗漏|仅支持|部分支持|不一致|无法|缺乏|缺少|不完全/.test(check);
}

/** 解释也不能自行添写亚型、药名或剂量。保留模型指出的明确不足。 */
export function safeReason(reason: string, quote: string): string {
  const b = plain(quote);
  const available = measures(quote);
  const risky = reason.split(/[。！？；，,;\n]|但(?:是)?|然而|不过/).some(part => {
    const a = plain(part);
    const caveat = /未(?:说明|提及|明确|指明|提到|给出|写明|限定|区分|指定|标明)|没有(?:说明|提及|明确|给出)|无法(?:判断|确认|支持|推断)|不能(?:说明|确认|支持|推断)|缺少|缺乏|未见/.test(a);
    if (caveat && !/(?<!无法|不能|不)支持|明确推荐|明确指出/.test(a)) return false;
    return measures(part).some(v => !available.includes(v)) || missingAgent(a, b) || missingCombination(a, b) ||
      (available.filter(v => dose.test(v)).length > 1 && dosePairs(a).some(pair => !dosePairs(b).includes(pair))) ||
      (a.includes('serotonin-iii') && !b.includes('serotonin-iii')) ||
      routes.some(([re]) => re.test(a) && !re.test(b));
  });
  if (risky) return '模型解释包含引句未明确给出的细节，请以原文及其上下文为准。';
  return reason;
}
