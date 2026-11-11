import type { ApiMessage, Citation } from './types';
import { formatNumberedCitations } from './citation-utils';

export interface FactCheckIssue {
  /** 原文中的问题片段或描述 */
  what: string;
  /** 处理方式：降级不确定 / 与病例或文献对齐 / 删除无据数字等 */
  action: string;
}

export interface FactCheckResult {
  status: 'ok' | 'revised';
  content: string;
  issues: FactCheckIssue[];
}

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

export const FACT_CHECK_SYSTEM = `你是麻醉科会诊意见的「事实与数字复核员」，不是知识发明者。

合法依据只有三类（三选一）：
A. 患者信息（病例原文数值/用药）；
B. 本轮「编号参考文献」（含复核前补充检索得到的条目）；
C. 系统会诊 Skill / 内置知识（草稿已标 [来源: Skill/内置知识…] 或与常规麻醉会诊路径一致且合理者）。

**既非 A/B/C 的确定剂量、时窗、百分比、指南结论 = 高幻觉风险**。

修订优先级（必须遵守）：
1. **优先补证据**：若补充/原有编号文献已能支撑某主张 → 保留或写清该数字，并标 \`[参考文献 k]\`（k 必须在列表内）；不要改成「请核对说明书」。
2. **Skill 内容保留**：已正确标注的 Skill 路径/剂量不要删改。
3. **仍无据时才降级**：确实找不到 A/B/C 支撑 → \`[来源: 证据不足/未核实]\`，或「请核对最新说明书/指南」，删除过度精确数字；**禁止**标「专家经验」伪装权威，**禁止**伪装成 Skill 或假编号。
4. 纠正与患者信息矛盾的数字；纠正弱相关硬套。
5. 禁止用你自己记得的新数值替换；不要新增剂量/文献来「补全」。
6. 保持 Markdown；可接受则 status=ok 且 content 原样返回。

只输出 JSON（不要 Markdown 围栏）：
{"status":"ok"|"revised","issues":[{"what":"...","action":"..."}],"content":"完整回复正文"}`;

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
      '[依据三选一]',
      'A 患者信息 / B 编号文献 / C Skill内置知识。',
      didGapSearch
        ? '本轮已对无据主张做过补充联网检索：若 B 中已有支撑，优先引用编号并保留数字，不要无故改成「请核对说明书」。'
        : '已正确标注的 Skill 内容请保留。',
      '仍既非 Skill、亦非编号文献、又非患者原文的确定数字 = 可能 LLM 瞎编，才降级为「证据不足/未核实」。',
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
      ? '优先用新文献支撑缺口主张；仍无据再降级。勿误伤 Skill。输出唯一 JSON。'
      : '优先抓「无来源确定数字」；勿误伤已标注的 Skill。输出唯一 JSON。'
  );

  return [
    { role: 'system', content: FACT_CHECK_SYSTEM },
    { role: 'user', content: parts.join('\n\n') },
  ];
}

/** 从模型输出中解析 JSON（容忍 ```json 围栏与前后废话） */
export function parseFactCheckResponse(raw: string, fallbackContent: string): FactCheckResult {
  const fallback: FactCheckResult = { status: 'ok', content: fallbackContent, issues: [] };
  const json = extractJsonObject(raw);
  if (!json) return fallback;

  try {
    const parsed = JSON.parse(json) as {
      status?: string;
      content?: string;
      issues?: unknown;
    };
    const status = parsed.status === 'revised' ? 'revised' : 'ok';
    const content =
      typeof parsed.content === 'string' && parsed.content.trim()
        ? parsed.content.trim()
        : fallbackContent;

    const issues: FactCheckIssue[] = Array.isArray(parsed.issues)
      ? parsed.issues
          .map((item) => {
            if (!item || typeof item !== 'object') return null;
            const row = item as { what?: unknown; action?: unknown };
            const what = typeof row.what === 'string' ? row.what.trim() : '';
            const action = typeof row.action === 'string' ? row.action.trim() : '';
            if (!what && !action) return null;
            return { what: what || '（未命名问题）', action: action || '已处理' };
          })
          .filter((x): x is FactCheckIssue => !!x)
          .slice(0, 20)
      : [];

    if (status === 'revised' && content === fallbackContent && issues.length === 0) {
      return { status: 'ok', content, issues: [] };
    }

    return { status, content, issues };
  } catch {
    return fallback;
  }
}
