import type { ApiMessage, Citation } from './types';
import { formatNumberedCitations } from './citation-utils';
import { extractClaimAnchors } from './citation-grounding';

export interface FactCheckIssue {
  /** 正文中需划线的原文短片段（须与草稿逐字一致，便于定位） */
  quote?: string;
  /** 问题说明 */
  what: string;
  /** 建议改法（仅建议，不自动改写正文） */
  action: string;
}

export interface FactCheckResult {
  /** revised = 发现待核对问题（正文仍保留原稿，仅划线标注） */
  status: 'ok' | 'revised';
  content: string;
  issues: FactCheckIssue[];
}

/** 划线标注包裹符（展示层再渲染为下划线） */
export const FACT_CHECK_MARK_RE = /⟪([^⟫]+)⟫/g;

export interface EvidenceGap {
  claim: string;
  query: string;
}

/** 从草稿抽出「既非 Skill、也非已有编号文献」的可检索缺口 */
export const GAP_EXTRACT_SYSTEM = `你是麻醉科会诊意见的「证据缺口扫描员」。

从草稿中找出：含确定剂量/时窗/百分比/评分/血压心率目标等，但
- 未标注 [来源: Skill/内置知识…]，且
- 未用 [参考文献 k]（或虽标注了证据不足/未核实/请核对说明书，但仍有可检索的具体主张）
的主张。

为每条缺口写一条短检索词（中文或英文均可），优先查指南/专家共识/综述，最多 3 条。
不要为纯 Skill 常规原则、患者原文数值、已有编号引用的内容建缺口。
若无缺口，queries 与 gaps 均为 []。

只输出 JSON（不要 Markdown 围栏）：
{"gaps":[{"claim":"...","query":"..."}],"queries":["..."]}`;

export const FACT_CHECK_SYSTEM = `你是麻醉科会诊意见的「事实与数字复核员」，只审阅、不改写正文。

合法依据只有三类（三选一）：
A. 患者信息（病例原文数值/用药）；
B. 本轮「编号参考文献」（含复核前补充检索得到的条目）；
C. 系统会诊 Skill / 内置知识（草稿已标 [来源: Skill/内置知识…] 或与常规麻醉会诊路径一致且合理者）。

**既非 A/B/C 的确定剂量、时窗、百分比、指南结论 = 高幻觉风险**。

复核规则（必须遵守）：
1. **禁止改写正文**：不要输出修改后的全文；系统只保留草稿，划线由客户端用关键数字/短语在原文定位，**不会让你改正文来实现标注**。
2. **只报告问题**：对无据数字、弱相关硬套引用、与病例矛盾处，写入 issues。
3. **quote 作定位提示**：尽量抄草稿原文短片段（含关键数字/时窗，宜 8～40 字）；若记不清整句，至少写出可检索的数字或专名（如「24%~50%」「43%」「<120/80」）。不要加省略号、不要改写措辞。
4. **action 只写建议**：如「改为 [来源: 证据不足/未核实]」「删除该 [参考文献 k]」「请核对最新说明书/指南」——供医师参考，系统不会自动套用。
5. **勿误伤 Skill**：已正确标注的 Skill 路径不要列为问题。
6. 无问题 → status=ok 且 issues=[]；有问题 → status=revised。

只输出 JSON（不要 Markdown 围栏）：
{"status":"ok"|"revised","issues":[{"quote":"草稿原文片段或关键数字","what":"问题说明","action":"建议改法"}]}`;

function extractJsonObject(raw: string): string | null {
  if (!raw?.trim()) return null;
  let text = raw.trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) text = fenced[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  return text.slice(start, end + 1);
}

export function buildGapExtractMessages(options: {
  draft: string;
  patientInfo?: string;
  existingCitations?: Citation[];
}): ApiMessage[] {
  const { draft, patientInfo, existingCitations = [] } = options;
  const parts: string[] = [];
  if (patientInfo?.trim()) {
    parts.push(`[患者信息]\n${patientInfo.trim().slice(0, 1500)}`);
  }
  if (existingCitations.length > 0) {
    parts.push(`[已有编号文献]\n${formatNumberedCitations(existingCitations)}`);
  } else {
    parts.push('[已有编号文献]\n（无）');
  }
  parts.push(`[会诊草稿]\n${draft.slice(0, 12000)}`);
  parts.push('请扫描证据缺口并输出 JSON。');
  return [
    { role: 'system', content: GAP_EXTRACT_SYSTEM },
    { role: 'user', content: parts.join('\n\n') },
  ];
}

export function parseGapSearchResponse(raw: string): {
  queries: string[];
  gaps: EvidenceGap[];
} {
  const empty = { queries: [] as string[], gaps: [] as EvidenceGap[] };
  const json = extractJsonObject(raw);
  if (!json) return empty;
  try {
    const parsed = JSON.parse(json) as { queries?: unknown; gaps?: unknown };
    const gaps: EvidenceGap[] = Array.isArray(parsed.gaps)
      ? parsed.gaps
          .map((g) => {
            if (!g || typeof g !== 'object') return null;
            const row = g as { claim?: unknown; query?: unknown };
            const claim = typeof row.claim === 'string' ? row.claim.trim() : '';
            const query = typeof row.query === 'string' ? row.query.trim() : '';
            if (!query) return null;
            return { claim: claim || query, query: query.slice(0, 120) };
          })
          .filter((x): x is EvidenceGap => !!x)
          .slice(0, 3)
      : [];

    let queries = Array.isArray(parsed.queries)
      ? parsed.queries
          .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
          .map((q) => q.trim().slice(0, 120))
          .slice(0, 3)
      : [];

    if (queries.length === 0 && gaps.length > 0) {
      queries = gaps.map((g) => g.query);
    }
    // 去重保序
    const seen = new Set<string>();
    queries = queries.filter((q) => {
      const k = q.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });

    return { queries, gaps };
  } catch {
    return empty;
  }
}

/** 把缺口查询拼成补充检索 Agent 的用户输入 */
export function buildGapSearchAgentInput(options: {
  gaps: EvidenceGap[];
  queries: string[];
  caseHint?: string;
}): string {
  const { gaps, queries, caseHint } = options;
  const lines: string[] = [
    '请为以下麻醉会诊主张补充检索权威依据（优先学会指南/专家共识/综述；忽略广告与无关网页）：',
  ];
  if (gaps.length > 0) {
    gaps.forEach((g, i) => {
      lines.push(`${i + 1}. 主张：${g.claim.slice(0, 200)}`);
      lines.push(`   检索词：${g.query}`);
    });
  } else {
    queries.forEach((q, i) => lines.push(`${i + 1}. ${q}`));
  }
  if (caseHint?.trim()) {
    lines.push('', `病例要点：${caseHint.trim().slice(0, 800)}`);
  }
  lines.push('', '请调用工具检索；返回与主张直接相关的文献即可。');
  return lines.join('\n');
}

/** 补检索后：把可核对依据写进正文（在事实复核之前完成，不把改正文留给复核） */
export const EVIDENCE_ALIGN_SYSTEM = `你是麻醉科会诊意见的「依据对齐写手」。

任务：在保留原有临床结构与建议的前提下，把依据写进正文。用户必须能在对应文献的「可核对摘录/标题」里找到主张中的关键数字或明确表述。

硬规则：
1. 只输出完整会诊正文（Markdown），不要 JSON，不要前言后语或过程说明。
2. 不要大幅改写临床路径；优先改「依据」层与来源标记。
3. \`[参考文献 k]\` 仅当主张能在该条可核对摘录或标题中对上；对不上禁止挂编号。
4. Skill/常规路径标 \`[来源: Skill/内置知识（未核对最新版）]\`。
5. 既非 Skill 也非摘录支撑的确定数字 → \`[来源: 证据不足/未核实]\` 或写「请核对说明书/指南」。
6. 禁止编造文献、剂量、指南年份；禁止标「专家经验」。
7. 一条结论通常 0～2 个编号；k 必须在本轮编号列表内。`;

export function buildEvidenceAlignMessages(options: {
  draft: string;
  citations: Citation[];
  patientInfo?: string;
  gaps?: EvidenceGap[];
}): ApiMessage[] {
  const { draft, citations, patientInfo, gaps = [] } = options;
  const parts: string[] = [];
  parts.push(
    [
      '[任务] 已对草稿中的无据主张做过补充联网检索。',
      '请把能核对的主张挂上 [参考文献 k]；摘录对不上的不要硬挂；',
      'Skill 标 Skill；仍无据的确定数字降为「证据不足/未核实」。',
      '输出完整正文。',
    ].join('')
  );
  if (patientInfo?.trim()) {
    parts.push(`[患者信息]\n${patientInfo.trim().slice(0, 1500)}`);
  }
  if (gaps.length > 0) {
    parts.push(
      `[本轮曾扫描的缺口主张]\n${gaps
        .map((g, i) => `${i + 1}. ${g.claim}${g.query ? `（检索：${g.query}）` : ''}`)
        .join('\n')}`
    );
  }
  if (citations.length > 0) {
    parts.push(
      `[可核对的编号文献]（仅允许引用 1–${citations.length}）\n${formatNumberedCitations(citations)}`
    );
  } else {
    parts.push('[可核对的编号文献]\n（无。禁止任何 [参考文献 k]。）');
  }
  parts.push(`[待对齐草稿]\n${draft.slice(0, 12000)}`);
  parts.push('请输出依据已对齐的完整正文（仅 Markdown 正文）。');
  return [
    { role: 'system', content: EVIDENCE_ALIGN_SYSTEM },
    { role: 'user', content: parts.join('\n\n') },
  ];
}

/** 解析依据对齐写手的全文输出；过短或空则回退草稿 */
export function parseEvidenceAlignResponse(raw: string, fallback: string): string {
  if (!raw?.trim()) return fallback;
  let text = raw.trim();
  const fenced = text.match(/```(?:markdown|md)?\s*([\s\S]*?)```/i);
  if (fenced) text = fenced[1].trim();
  // 去掉偶发的「好的，以下是…」前言
  text = text.replace(/^(?:好的[，,]?|以下是|修订后的?(?:正文|会诊意见)[：:]?\s*)+/i, '').trim();
  if (text.length < Math.min(80, Math.floor(fallback.length * 0.35))) return fallback;
  return text;
}

export function buildFactCheckMessages(options: {
  draft: string;
  patientInfo?: string;
  userQuestion?: string;
  citations?: Citation[];
  /** 本轮是否刚做了缺口补检索 */
  didGapSearch?: boolean;
}): ApiMessage[] {
  const { draft, patientInfo, userQuestion, citations = [], didGapSearch } = options;
  const parts: string[] = [];

  parts.push(
    [
      '[依据三选一 · 只审阅不改写]',
      'A 患者信息 / B 编号文献 / C Skill内置知识。',
      didGapSearch
        ? '本轮已补检索并把可核对依据写进正文：若 B 已能支撑则不要列为问题；仍无据才写入 issues。'
        : '已正确标注的 Skill 内容不要列为问题。',
      '禁止输出改写后的全文（依据应已在生成/对齐阶段写好）；只给 quote + what + action。',
    ].join('')
  );

  if (patientInfo?.trim()) {
    parts.push(`[患者信息]\n${patientInfo.trim().slice(0, 2500)}`);
  }
  if (userQuestion?.trim()) {
    parts.push(`[本轮用户问题]\n${userQuestion.trim().slice(0, 2000)}`);
  }
  if (citations.length > 0) {
    parts.push(`[可核对的编号文献]（B 类${didGapSearch ? '，含补检索' : ''}）\n${formatNumberedCitations(citations)}`);
  } else {
    parts.push(
      '[可核对的编号文献]\n（无。禁止保留 [参考文献 k]。Skill 用 Skill 标签；其余无据确定数字降为「证据不足/未核实」。）'
    );
  }
  parts.push(`[待复核回复草稿]\n${draft.slice(0, 14000)}`);
  parts.push(
    didGapSearch
      ? '有文献支撑的不要报问题；仍无据则报 quote/建议。勿误伤 Skill。输出唯一 JSON。'
      : '优先抓「无来源确定数字」与假引用；勿误伤 Skill。输出唯一 JSON。'
  );

  return [
    { role: 'system', content: FACT_CHECK_SYSTEM },
    { role: 'user', content: parts.join('\n\n') },
  ];
}

/** 从模型输出中解析 JSON（容忍 ```json 围栏与前后废话）；正文始终用草稿，忽略模型改写 */
export function parseFactCheckResponse(raw: string, fallbackContent: string): FactCheckResult {
  const fallback: FactCheckResult = { status: 'ok', content: fallbackContent, issues: [] };
  const json = extractJsonObject(raw);
  if (!json) return fallback;

  try {
    const parsed = JSON.parse(json) as {
      status?: string;
      issues?: unknown;
    };

    const issues: FactCheckIssue[] = Array.isArray(parsed.issues)
      ? parsed.issues
          .map((item) => {
            if (!item || typeof item !== 'object') return null;
            const row = item as { quote?: unknown; what?: unknown; action?: unknown };
            const quote = typeof row.quote === 'string' ? row.quote.trim() : '';
            const what = typeof row.what === 'string' ? row.what.trim() : '';
            const action = typeof row.action === 'string' ? row.action.trim() : '';
            if (!what && !action && !quote) return null;
            const issue: FactCheckIssue = {
              what: what || (quote ? `待核对：${quote}` : '（未命名问题）'),
              action: action || '请人工核对并按科室规范修订',
            };
            if (quote) issue.quote = quote;
            return issue;
          })
          .filter((x): x is FactCheckIssue => !!x)
          .slice(0, 20)
      : [];

    const status =
      parsed.status === 'revised' || issues.length > 0
        ? issues.length > 0
          ? 'revised'
          : 'ok'
        : 'ok';

    // 永不采用模型改写正文
    return { status, content: fallbackContent, issues };
  } catch {
    return fallback;
  }
}

const SOURCE_MARK_IN_TEXT = /\[(?:参考文献|来源\s*[:：])/;

function hasSourceMarker(text: string): boolean {
  return SOURCE_MARK_IN_TEXT.test(text);
}

/** 把命中位置扩成短句（去掉来源标记），供划线展示 */
export function expandSpanAround(
  content: string,
  index: number,
  hitLen: number,
  maxLen = 48
): string {
  if (index < 0 || index >= content.length) return '';
  const before = content.slice(0, index);
  const after = content.slice(index + hitLen);
  const boundaryBefore = Math.max(
    before.lastIndexOf('。'),
    before.lastIndexOf('；'),
    before.lastIndexOf('\n'),
    before.lastIndexOf('！'),
    before.lastIndexOf('？'),
    before.lastIndexOf('，')
  );
  let start = boundaryBefore >= 0 ? boundaryBefore + 1 : Math.max(0, index - 16);
  const afterBoundary = after.search(/[。；\n！？，]/);
  let end =
    afterBoundary >= 0
      ? index + hitLen + afterBoundary
      : Math.min(content.length, index + hitLen + 24);
  // 控制长度：过长则夹住命中点
  if (end - start > maxLen) {
    const pad = Math.floor((maxLen - hitLen) / 2);
    start = Math.max(start, index - Math.max(4, pad));
    end = Math.min(end, start + maxLen);
  }
  return content
    .slice(start, end)
    .replace(/\[(?:参考文献\s*[^\]]+|来源\s*[:：][^\]]+)\]/g, '')
    .replace(/⟪|⟫/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeForLooseMatch(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[～—至到]/g, '~')
    .replace(/％/g, '%')
    .replace(/＜/g, '<')
    .replace(/＞/g, '>');
}

/** 从 issue 文本抽可用于正文定位的候选（数字锚点 + 短中文专名） */
export function extractLocateCandidates(issue: FactCheckIssue): string[] {
  const blob = `${issue.quote || ''} ${issue.what || ''}`;
  const out: string[] = [];
  const quote = (issue.quote || '').trim();
  if (quote.length >= 4 && quote.length <= 80 && !hasSourceMarker(quote)) {
    out.push(quote);
  }
  for (const a of extractClaimAnchors(blob)) {
    if (a.length >= 2) out.push(a);
  }
  // 血压/不等式等：<120/80、120/80 mmHg
  const bp = blob.match(/<?\s*\d{2,3}\s*\/\s*\d{2,3}\s*(?:mmHg)?/gi) || [];
  for (const b of bp) out.push(b.replace(/\s+/g, ''));
  // quote/what 里连续中文 3～12 字
  const cn = blob.match(/[\u4e00-\u9fa5]{3,12}/g) || [];
  for (const t of cn) {
    if (
      !/^(问题|建议|改为|删除|请核对|证据不足|未核实|无据|缺乏|文献|来源|草稿|正文)/.test(t)
    ) {
      out.push(t);
    }
  }
  return [...new Set(out)].sort((a, b) => b.length - a.length).slice(0, 12);
}

/**
 * 在正文中为单条 issue 定位一段原文（纯本地匹配，不改正文结构）。
 * 优先精确 quote → 数字/专名锚点 → 扩成短句。
 */
export function locateIssueSpan(content: string, issue: FactCheckIssue): string | null {
  if (!content?.trim()) return null;
  const plain = content.replace(/⟪|⟫/g, '');
  const quote = (issue.quote || '').trim();
  if (quote.length >= 4 && !hasSourceMarker(quote) && plain.includes(quote)) {
    return quote.length > 56 ? quote.slice(0, 56) : quote;
  }

  const candidates = extractLocateCandidates(issue);
  const normPlain = normalizeForLooseMatch(plain);

  for (const cand of candidates) {
    if (cand.length < 2) continue;
    if (hasSourceMarker(cand)) continue;
    // 精确子串
    const idx = plain.indexOf(cand);
    if (idx >= 0) {
      const span = expandSpanAround(plain, idx, cand.length);
      if (span.length >= 2) return span;
    }
    // 宽松：忽略空白/~ 变体
    const normCand = normalizeForLooseMatch(cand);
    if (normCand.length < 2) continue;
    const nIdx = normPlain.indexOf(normCand);
    if (nIdx < 0) continue;
    // 用正则在原文找近似片段（数字与单位）
    const looseRe = new RegExp(
      normCand
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/~/g, '[~\\-～—至到]')
        .replace(/%/g, '[%％]')
        .replace(/\//g, '\\s*\\/\\s*')
        .replace(/</g, '[<＜]?\\s*'),
      'i'
    );
    const m = plain.match(looseRe);
    if (m && m.index != null) {
      const span = expandSpanAround(plain, m.index, m[0].length);
      if (span.length >= 2) return span;
    }
  }
  return null;
}

export interface FactCheckAnnotateResult {
  content: string;
  /** 每条 issue 实际划到的原文（可能与 quote 不同） */
  resolvedQuotes: Array<string | null>;
}

/**
 * 本地划线标注：LLM 只报告问题，客户端用关键语句/数字在原文定位并包 ⟪…⟫。
 * 不调用模型改写正文。
 */
export function applyFactCheckUnderlines(
  content: string,
  issues: FactCheckIssue[]
): string {
  return annotateFactCheckIssues(content, issues).content;
}

export function annotateFactCheckIssues(
  content: string,
  issues: FactCheckIssue[]
): FactCheckAnnotateResult {
  if (!content || issues.length === 0) {
    return { content, resolvedQuotes: issues.map(() => null) };
  }

  const resolvedQuotes: Array<string | null> = [];
  const spans: string[] = [];
  for (const issue of issues) {
    const span = locateIssueSpan(content, issue);
    resolvedQuotes.push(span);
    if (span && span.length >= 2 && !hasSourceMarker(span)) spans.push(span);
  }

  // 长片段优先，只替换第一处
  const unique = [...new Set(spans)].sort((a, b) => b.length - a.length);
  let out = content;
  for (const span of unique) {
    if (out.includes(`⟪${span}⟫`)) continue;
    if (!out.includes(span)) continue;
    const escaped = span.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escaped), `⟪${span}⟫`);
  }
  return { content: out, resolvedQuotes };
}

/** 复核问题里未能在正文划到线的条目（需单独可点开） */
export function unmatchedFactCheckIssues(
  content: string,
  issues: FactCheckIssue[]
): FactCheckIssue[] {
  if (!issues.length) return [];
  const { resolvedQuotes } = annotateFactCheckIssues(content.replace(/⟪|⟫/g, ''), issues);
  return issues.filter((_, i) => !resolvedQuotes[i]);
}

/** 把 ⟪hit⟫ 拆成可渲染片段 */
export function splitFactCheckMarks(text: string): Array<{ text: string; marked: boolean }> {
  const parts: Array<{ text: string; marked: boolean }> = [];
  const re = /⟪([^⟫]+)⟫/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index), marked: false });
    parts.push({ text: m[1], marked: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), marked: false });
  return parts.length ? parts : [{ text, marked: false }];
}
