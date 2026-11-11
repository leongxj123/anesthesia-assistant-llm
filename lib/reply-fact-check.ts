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

export const FACT_CHECK_SYSTEM = `你是麻醉科会诊意见的「事实与数字复核员」，不是知识发明者。

合法依据只有三类（三选一）：
A. 患者信息（病例原文数值/用药）；
B. 本轮「编号参考文献」；
C. 系统会诊 Skill / 内置知识（草稿已标 [来源: Skill/内置知识…] 或与常规麻醉会诊路径一致且合理者）。

**既非 A/B/C 的确定剂量、时窗、百分比、指南结论 = 高幻觉风险（模型自述）**，必须降级，不可放行。

任务优先级：
1. 找出「无来源却写成确定数字/指南」的句子 → 改为 [来源: 专家经验] +「证据不足」，或改为「请核对最新说明书/指南」，删除过度精确数字；**禁止**改标成 Skill 或假 [参考文献 k]。
2. 纠正与患者信息矛盾的数字。
3. 纠正未提供的文献编号、或弱相关网页硬套到常规路径上（可改为 Skill 标签，若确属常规路径；否则降为专家经验）。
4. **不要**因为「编号文献未写到」就删改已正确标注的 Skill 内容。

硬性规则：
- 禁止用你自己记得的新数值替换草稿。
- 不要新增剂量、评分或文献来「补全」。
- 保持 Markdown 结构；非必要不改无关段落。
- 可接受则 status=ok 且 content 原样返回。

只输出一个 JSON 对象（不要 Markdown 围栏）：
{"status":"ok"|"revised","issues":[{"what":"...","action":"..."}],"content":"完整回复正文"}`;

export function buildFactCheckMessages(options: {
  draft: string;
  patientInfo?: string;
  userQuestion?: string;
  citations?: Citation[];
}): ApiMessage[] {
  const { draft, patientInfo, userQuestion, citations = [] } = options;
  const parts: string[] = [];

  parts.push(
    [
      '[依据三选一]',
      'A 患者信息 / B 编号文献 / C Skill内置知识。',
      '已正确标注的 Skill 内容请保留。',
      '既非 Skill、亦非编号文献、又非患者原文的确定数字 = 可能是 LLM 瞎编，必须降级为专家经验+证据不足或请核对说明书，禁止伪装成 Skill/文献。',
    ].join('')
  );

  if (patientInfo?.trim()) {
    parts.push(`[患者信息]\n${patientInfo.trim().slice(0, 2500)}`);
  }
  if (userQuestion?.trim()) {
    parts.push(`[本轮用户问题]\n${userQuestion.trim().slice(0, 2000)}`);
  }
  if (citations.length > 0) {
    parts.push(
      `[可核对的编号文献]（B 类）\n${formatNumberedCitations(citations)}`
    );
  } else {
    parts.push(
      '[可核对的编号文献]\n（无。禁止保留 [参考文献 k]。Skill 用 Skill 标签；其余无据确定数字降为专家经验/证据不足。）'
    );
  }
  parts.push(`[待复核回复草稿]\n${draft.slice(0, 14000)}`);
  parts.push(
    '优先抓「无来源确定数字」；勿误伤已标注的 Skill。输出唯一 JSON。'
  );

  return [
    { role: 'system', content: FACT_CHECK_SYSTEM },
    { role: 'user', content: parts.join('\n\n') },
  ];
}

/** 从模型输出中解析 JSON（容忍 ```json 围栏与前后废话） */
export function parseFactCheckResponse(raw: string, fallbackContent: string): FactCheckResult {
  const fallback: FactCheckResult = { status: 'ok', content: fallbackContent, issues: [] };
  if (!raw?.trim()) return fallback;

  let text = raw.trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) text = fenced[1].trim();

  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return fallback;

  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as {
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
