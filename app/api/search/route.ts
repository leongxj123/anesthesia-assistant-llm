export const runtime = 'edge';

/**
 * Extract multi-query search dimensions from patient info for consultation mode.
 * Splits the user input into multiple focused search queries covering:
 * - Primary diagnosis / comorbidities
 * - Surgical procedure + anesthesia
 * - Medication interactions with anesthesia
 */
function buildMultiQueries(userInput: string): string[] {
  const queries: string[] = [];

  // Always include the original query (trimmed)
  const trimmed = userInput.slice(0, 500);
  queries.push(trimmed);

  // Try to extract key medical dimensions
  const diagnosisKeywords = ['高血压', '糖尿病', '冠心病', '心脏', '肝', '肾', '哮喘', 'COPD', '慢阻肺', '脑梗', '脑卒中', '房颤', '心衰', '肺', '甲亢', '甲减', '贫血', '凝血', '血小板', '肥胖', 'BMI', 'ASA', '困难气道', '过敏', '嗜铬细胞瘤', '肺栓塞', '深静脉血栓', '主动脉夹层', '帕金森', '癫痫', '重症肌无力', '肺动脉高压', '心包积液', '前置胎盘', '胰腺炎', '肺结核', '气胸', '红斑狼疮', '强直性脊柱炎', '肝硬化'];
  const surgeryKeywords = ['手术', '切除', '置换', '修补', '移植', '腔镜', '内镜', '介入', '剖宫产', '骨折', '固定', '清创', '引流'];
  const medicationKeywords = ['阿司匹林', '华法林', '氯吡格雷', '利伐沙班', '肝素', '胰岛素', '二甲双胍', '降压药', '抗凝', '抗血小板', 'ACEI', 'ARB', 'β受体', '他汀', '激素', '免疫抑制'];

  const foundDiagnoses = diagnosisKeywords.filter((k) => userInput.includes(k));
  const foundSurgeries = surgeryKeywords.filter((k) => userInput.includes(k));
  const foundMedications = medicationKeywords.filter((k) => userInput.includes(k));

  // Build focused queries
  if (foundDiagnoses.length > 0 && foundSurgeries.length > 0) {
    queries.push(`${foundDiagnoses.join(' ')} 患者 ${foundSurgeries.join(' ')} 麻醉注意事项 围术期管理`);
  }
  if (foundDiagnoses.length > 0) {
    queries.push(`${foundDiagnoses.join(' ')} 麻醉风险评估 围术期并发症`);
  }
  if (foundMedications.length > 0) {
    queries.push(`${foundMedications.join(' ')} 围术期用药管理 麻醉药物相互作用`);
  }

  // Deduplicate and limit to 3 queries
  return [...new Set(queries)].slice(0, 3);
}

async function fetchMetaso(query: string, apiKey: string): Promise<Response> {
  return fetch('https://metaso.cn/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    },
    body: JSON.stringify({
      model: 'fast_thinking',
      messages: [{ role: 'user', content: query }],
      stream: true,
      conciseSnippet: true,
      scope: 'scholar',
    }),
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const query = body.query || '';
    const multiQuery = body.multiQuery === true;
    const apiKey = body.apiKey || process.env.METASO_API_KEY || '';

    if (!apiKey) {
      return new Response(JSON.stringify({ error: '未配置秘塔API Key' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Single query mode: stream directly
    if (!multiQuery) {
      const upstream = await fetchMetaso(query, apiKey);
      if (!upstream.ok) {
        const errText = await upstream.text();
        return new Response(JSON.stringify({ error: `秘塔API请求失败: ${upstream.status} - ${errText}` }), {
          status: upstream.status,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(upstream.body, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        },
      });
    }

    // Multi-query mode: run multiple searches, merge results, stream as SSE
    const queries = buildMultiQueries(query);

    // Fetch all queries in parallel
    const responses = await Promise.allSettled(queries.map((q) => fetchMetaso(q, apiKey)));

    // Collect all response bodies
    const bodies: ReadableStream<Uint8Array>[] = [];
    for (const result of responses) {
      if (result.status === 'fulfilled' && result.value.ok && result.value.body) {
        bodies.push(result.value.body);
      }
    }

    if (bodies.length === 0) {
      return new Response(JSON.stringify({ error: '所有文献检索查询均失败' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // If only one succeeded, stream it directly
    if (bodies.length === 1) {
      return new Response(bodies[0], {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        },
      });
    }

    // Multiple results: read all, merge, re-emit as SSE
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const allCitations: unknown[] = [];
        const allContents: string[] = [];

        for (const body of bodies) {
          const reader = body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let content = '';

          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });

              const lines = buffer.split('\n');
              buffer = lines.pop() || '';

              for (const line of lines) {
                if (!line.startsWith('data: ')) continue;
                const data = line.slice(6).trim();
                if (data === '[DONE]') continue;
                try {
                  const parsed = JSON.parse(data);
                  const delta = parsed.choices?.[0]?.delta;
                  if (delta?.content) content += delta.content;
                  if (delta?.citations) {
                    for (const c of delta.citations) {
                      if (!allCitations.some((e: unknown) => (e as { link?: string }).link === c.link)) {
                        allCitations.push(c);
                      }
                    }
                  }
                } catch { /* skip malformed */ }
              }
            }
          } catch { /* stream error, continue with what we have */ }

          if (content) allContents.push(content);
        }

        // Emit merged citations first
        if (allCitations.length > 0) {
          const citationEvent = {
            choices: [{ delta: { citations: allCitations } }],
          };
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(citationEvent)}\n\n`));
        }

        // Emit merged content
        const mergedContent = allContents.join('\n\n---\n\n');
        if (mergedContent) {
          const contentEvent = {
            choices: [{ delta: { content: mergedContent } }],
          };
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(contentEvent)}\n\n`));
        }

        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
