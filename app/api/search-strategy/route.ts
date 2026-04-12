export const runtime = 'edge';

const STRATEGY_SYSTEM_PROMPT = `你是麻醉科文献检索策略专家。根据用户提供的患者信息或医学问题，生成精准的文献检索策略。

要求：
1. 分析患者的核心诊断、合并症、手术类型、关键风险点
2. 为每个临床维度生成聚焦的检索词组合
3. 中文检索词用于秘塔学术检索（侧重临床实用性）
4. 英文检索词用于PubMed检索（侧重循证医学证据）
5. 检索词要体现你对该病种麻醉管理重点的理解

严格输出以下JSON格式，不要输出任何其他内容：
{
  "metaso_queries": ["中文检索词组合1", "中文检索词组合2", "中文检索词组合3"],
  "pubmed_query": "English AND search AND terms",
  "key_concerns": ["核心关注点1", "核心关注点2"]
}

规则：
- metaso_queries: 2-3个中文检索词组合，每个聚焦不同临床维度
- pubmed_query: 1个PubMed布尔检索式，用AND/OR连接MeSH词或关键词
- key_concerns: 2-3个该患者麻醉管理的核心关注点（用于后续相关性判断）
- 只输出JSON，不要解释`;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const apiUrl = body.apiUrl || process.env.DEEPSEEK_API_URL || 'https://api.deepseek.com/v1/chat/completions';
    const apiKey = body.apiKey || process.env.DEEPSEEK_API_KEY || '';
    const model = body.model || 'deepseek-chat';

    if (!apiKey) {
      return new Response(JSON.stringify({ error: 'No API key' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const userInput = (body.userInput || '').slice(0, 1500);

    const upstream = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: STRATEGY_SYSTEM_PROMPT },
          { role: 'user', content: userInput },
        ],
        stream: false,
        temperature: 0.1,
        max_tokens: 500,
      }),
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      return new Response(JSON.stringify({ error: `Strategy API failed: ${upstream.status} - ${errText}` }), {
        status: upstream.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const result = await upstream.json();
    const content = result.choices?.[0]?.message?.content || '';

    // Extract JSON from response (handle potential markdown wrapping)
    let jsonStr = content.trim();
    const jsonMatch = jsonStr.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      jsonStr = jsonMatch[0];
    }

    try {
      const strategy = JSON.parse(jsonStr);
      return new Response(JSON.stringify(strategy), {
        headers: { 'Content-Type': 'application/json' },
      });
    } catch {
      // If JSON parsing fails, return the raw content for debugging
      return new Response(JSON.stringify({ error: 'Failed to parse strategy', raw: content }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
