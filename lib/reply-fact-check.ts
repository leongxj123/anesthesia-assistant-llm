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

任务：核对即将展示给医师的回复草稿，重点检查：
1. 具体数字（剂量、mg/kg、评分、百分比、停药天数、时窗、实验室阈值、ASA 死亡率等）是否有依据；
2. 数字是否与「患者信息 / 编号文献」矛盾；
3. 是否编造了未提供的文献编号、指南名与年份。

硬性规则（违反即不合格）：
- 禁止用你自己「记得」的数值去替换草稿中的数字；只有患者原文或编号文献/明确列出的证据里出现的数字，才可作为改正依据。
- 若某数字无法在证据或患者信息中核对：不要编造正确值；改为不确定表述（如「请核对最新说明书/指南」）或删除过度精确的数字并标明「证据不足」。
- 不要为了「显得专业」新增剂量、评分或文献。
- 保持原有结构与 Markdown；非必要不改写无关段落。
- 若整体可接受，status 必须为 ok，content 原样返回。

只输出一个 JSON 对象（不要 Markdown 围栏），格式：
{"status":"ok"|"revised","issues":[{"what":"...","action":"..."}],"content":"完整回复正文"}`;

export function buildFactCheckMessages(options: {
  draft: string;
  patientInfo?: string;
  userQuestion?: string;
  citations?: Citation[];
}): ApiMessage[] {
  const { draft, patientInfo, userQuestion, citations = [] } = options;
  const parts: string[] = [];

  if (patientInfo?.trim()) {
    parts.push(`[患者信息]\n${patientInfo.trim().slice(0, 2500)}`);
  }
  if (userQuestion?.trim()) {
    parts.push(`[本轮用户问题]\n${userQuestion.trim().slice(0, 2000)}`);
  }
  if (citations.length > 0) {
    parts.push(
      `[可核对的编号文献]（仅这些可作为「文献依据」）\n${formatNumberedCitations(citations)}`
    );
  } else {
    parts.push('[可核对的编号文献]\n（无。不得保留草稿中的 [参考文献 k]；具名指南无据时须降级。）');
  }
  parts.push(`[待复核回复草稿]\n${draft.slice(0, 14000)}`);
  parts.push(
    '请按系统规则复核。优先检查剂量、评分、百分比、时窗与引用标记。输出唯一 JSON。'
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

    // 模型偶发 status=revised 但 content 未变 → 视为 ok
    if (status === 'revised' && content === fallbackContent && issues.length === 0) {
      return { status: 'ok', content, issues: [] };
    }

    return { status, content, issues };
  } catch {
    return fallback;
  }
}
