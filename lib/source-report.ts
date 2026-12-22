import type { ToolTraceItem } from './agent-tools';
import type { Citation, LiteratureSource, SourceReport } from './types';

const sourceTools: Record<LiteratureSource, string[]> = {
  metaso: ['metaso_scholar_search'],
  pubmed: ['pubmed_search'],
  deepseek: ['deepseek_web_search', 'deepseek_web_fetch'],
};

// 仅折叠无法提取网页正文的技术详情。检索整体失败、鉴权、限流等仍在正文旁单独提示。
export function isPageReadNotice(text: string) {
  return /^(?:DeepSeek )?(?:未能读取(?:部分)?网页正文|部分网页未能提取正文|未返回可用网页正文)/.test(text)
    && !/HTTP (?:40[123]|429)|鉴权|额度|限流|权限|配置/.test(text);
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
