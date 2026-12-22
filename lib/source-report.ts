import type { ToolTraceItem } from './agent-tools';
import type { ChatMessage, Citation, LiteratureSource, SourceReport } from './types';

const sourceTools: Record<LiteratureSource, string[]> = {
  metaso: ['metaso_scholar_search'],
  pubmed: ['pubmed_search'],
  deepseek: ['deepseek_web_search', 'deepseek_web_fetch'],
};

const needsAction = /HTTP\s+(?:40[123]|429)\b|鉴权|额度|限流|权限|配置|API Key|请求过于频繁/i;

export function isPageReadNotice(text: string) {
  return /^(?:DeepSeek )?(?:未能读取(?:部分)?网页正文|部分网页未能提取正文|未返回可用网页正文)/.test(text)
    && !needsAction.test(text);
}

/** 旧会话只存下提示文字，不能从“上游请求失败”反推当时的 HTTP 状态。 */
export function retrievalNotices(warnings?: string[]): string[] {
  const notices = new Set<string>();
  for (const raw of warnings || []) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const text = raw.trim();
    if ((isPageReadNotice(text) || /^(?:网页读取失败|网页抓取失败|DeepSeek 网页抓取失败)/.test(text)) && /HTTP\s+404\b/.test(text)) {
      notices.add('DeepSeek 部分网页未能提取正文（HTTP 404），请对照原文核实相关引用。');
    } else if (/^(?:网页读取失败|网页抓取失败|DeepSeek 网页抓取失败|未取得可读取的网页内容)/.test(text)) {
      const status = text.match(/\bHTTP\s+([45]\d{2})\b/i)?.[1];
      const reason = status ? `（HTTP ${status}）` : '';
      notices.add(`DeepSeek 未能读取部分网页正文${reason}，相关引用请对照原文核实。`);
    } else {
      notices.add(text);
    }
  }
  return [...notices];
}

/** 旧会话可能只有一条 502 提示。正文引用、初检候选和事后单独补查必须分开判断。 */
export function retrievalFeedback(message: ChatMessage) {
  const notices = retrievalNotices(message.retrievalWarnings);
  const details = new Set<string>();
  const alerts = new Set<string>();
  const missing = notices.some(text => /未获联网文献支持|未取得可用于正文|回复未引用联网文献/.test(text));
  const unavailable = !message.citations?.length && (missing ||
    (!!(message.retrieval?.length || notices.length) && !message.generation && !!message.content.trim()));
  const noTopic = notices.some(text => text.includes('未能识别医学主题'));
  let pageIssue = false;
  let incomplete = false;
  if (message.retrievalFallbackReason) details.add(message.retrievalFallbackReason);
  for (const notice of notices) {
    const text = notice.replace(/，(?:本轮)?回答未获联网文献支持。?$/, '');
    if (!text || /^(?:本轮未取得可用于正文的相关文献|本条回复未引用联网文献|本轮回答未获联网文献支持)/.test(text)) continue;
    if (needsAction.test(text)) {
      alerts.add(text);
    } else if (isPageReadNotice(text)) {
      pageIssue = true;
      details.add(text);
    } else if (/^PubMed 部分完成，保留 \d+ 条（PubMed 有 \d+ 条仅含书目信息，未取得摘要）$/.test(text)) {
      // 题录无摘要并不表示检索失败，保留具体条数供展开查看。
      details.add(text);
    } else if (/^(?:检索规划|检索未完成|已改用医学主题检索|秘塔(?:检索失败|仅完成部分检索)|(?:PubMed|DeepSeek) (?:检索失败|部分完成))/.test(text)) {
      incomplete = true;
      details.add(text);
    } else {
      alerts.add(text);
    }
  }
  const hint = unavailable
    ? (noTopic ? '本条回复没有联网引用。请写明疾病、手术或药物名称后重试。' : '本条回复没有联网引用，请核对关键结论。')
    : pageIssue ? '部分网页未能读取正文，相关引用请核对原文。'
    : incomplete ? '部分检索未完成，请查看检索详情。' : '';
  return { unavailable, hint, alerts: [...alerts], details: [...details] };
}

/** 数量是本轮去重后的候选条目数，不代表正文实际引用数。 */
export function sourceReport(sources: LiteratureSource[], trace: ToolTraceItem[], items: Citation[]): SourceReport[] {
  return sources.map((source) => {
    const calls = trace.filter((item) => sourceTools[source].includes(item.name));
    const status = calls.length === 0 ? 'unused'
      : !calls.some((item) => item.ok) ? 'failed'
      : calls.some((item) => !item.ok || item.partial) ? 'partial' : 'done';
    return { source, status, count: items.filter((item) => item.source === source).length };
  });
}
