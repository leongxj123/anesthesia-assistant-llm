/**
 * 判断本轮是否应跳过联网/文献检索。
 * 典型误用：总结/改写/「当前意见是什么」仍开检索 → Agent 跑偏或抱怨缺病例。
 */
export function shouldSkipLiteratureSearch(userInput: string, isFollowUp: boolean): boolean {
  if (!isFollowUp) return false;

  const t = userInput.trim().replace(/\s+/g, ' ');
  if (!t) return true;

  if (/不要检索|无需检索|不用检索|关闭检索|别搜索|基于上文|根据上文|仅根据上文|不要联网/.test(t)) {
    return true;
  }

  // 总结 / 改写 / 压缩类
  if (
    /总结为\s*\d+\s*字/.test(t) ||
    /写成?\s*\d+\s*字/.test(t) ||
    /\d+\s*字(以内|左右)?(的)?(会诊|总结|意见|摘要)/.test(t) ||
    /^(请)?(帮我)?(再)?(总结|概括|简述|精简|压缩|改写|润色|缩短)/.test(t)
  ) {
    return true;
  }

  // 「当前会诊意见 / 结论是什么」——应基于上文汇总，无需再搜
  if (
    /(当前|现在|目前|最终)?(的)?(会诊)?意见是什么/.test(t) ||
    /所以(呢|当前|现在)?/.test(t) ||
    /^(结论|汇总|归纳)(一下|是什么)?$/.test(t) ||
    /给出(当前|现在|最终)?(结论|意见)/.test(t) ||
    /把(上面|上文|之前).{0,8}(总结|汇总|归纳)/.test(t)
  ) {
    return true;
  }

  // 短追问且明显是格式/长度/确认类
  if (t.length <= 48 && /(总结|概括|精简|压缩|改写|润色|翻译|排版|只要|仅要|意见是什么|结论是什么)/.test(t)) {
    return true;
  }

  return false;
}

/** 从用户话里提取「N字」目标；没有则 null */
export function extractTargetCharLimit(userInput: string): number | null {
  const m = userInput.match(/(\d{2,4})\s*字/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  if (!Number.isFinite(n) || n < 20 || n > 2000) return null;
  return n;
}

/** 追问场景追加给模型的约束说明 */
export function buildSkipLitFollowUpNote(userInput: string): string {
  const limit = extractTargetCharLimit(userInput);
  const parts = [
    '（说明：本轮为总结/确认类追问，已跳过联网检索。',
    '请严格基于上文会诊内容作答；不要引入上文未讨论的新专题；不要编造参考文献编号；不要检索或引用病历书写/文书规范类材料。',
  ];
  if (limit) {
    parts.push(
      `字数要求：会诊意见正文（不含免责声明、称谓落款）严格控制在约 ${limit} 字以内，宁可略少不可明显超长。`
    );
  }
  parts.push('）');
  return `${userInput}\n\n${parts.join('')}`;
}

/** 供检索 Agent 使用的上文摘要（病例 + 最近助手要点） */
export function buildAgentConversationContext(
  messages: Array<{ role: string; content: string }>,
  maxChars = 3200
): string {
  const parts: string[] = [];
  let used = 0;
  for (const m of messages) {
    if (m.role !== 'user' && m.role !== 'assistant') continue;
    const text = m.content.trim();
    if (!text) continue;
    const label = m.role === 'user' ? '用户' : '助手';
    const chunk = `[${label}]\n${text.slice(0, 1400)}`;
    if (used + chunk.length > maxChars) break;
    parts.push(chunk);
    used += chunk.length;
  }
  return parts.join('\n\n');
}

/**
 * 追问时把最早的较长病例文本并入相关度过滤 query，避免只按短追问打分而误杀/误留。
 */
export function buildLiteratureFilterQuery(
  messages: Array<{ role: string; content: string }>,
  userInput: string
): string {
  const priorUsers = messages
    .filter((m) => m.role === 'user')
    .map((m) => m.content.trim())
    .filter(Boolean);
  const longest = [...priorUsers].sort((a, b) => b.length - a.length)[0] || '';
  if (longest && longest !== userInput.trim() && longest.length > 80) {
    return `${longest.slice(0, 1600)}\n${userInput}`;
  }
  return userInput;
}
