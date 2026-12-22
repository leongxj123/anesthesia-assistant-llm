import { modelEndpoint } from '@/lib/model-endpoint';
export const runtime = 'nodejs';
export const maxDuration = 60;

import { sanitizeOcrText } from '@/lib/ocr-sanitize';
import { fetchSearchJson, searchErrorResponse } from '@/lib/search-request';

const EXTRACT_PROMPT = `任务：OCR。把图片里能看见的文字原样抄下来。

硬性规则：
- 只输出图片中的文字本身；保留原有换行、数字与单位。
- 禁止复述本提示、禁止分析、禁止猜测、禁止「需要确认/让我们/大概是」等思维过程。
- 看不清写【不清】；不要编造图片没有的字。
- 第一行就必须是图片文字，不要写任何开场白。`;

/**
 * 使用 DeepSeek Flash（Vision）识读医学图片
 * @see https://api-docs.deepseek.com/zh-cn/guides/vision
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const imageDataUrl = body.imageDataUrl as string | undefined;
    const fileName = (body.fileName as string) || 'image';
    const { apiUrl, apiKey } = modelEndpoint(body);
    // 官方 Vision 模型为 deepseek-flash
    const model = body.model || process.env.VISION_MODEL || 'deepseek-flash';

    if (!imageDataUrl || !imageDataUrl.startsWith('data:image')) {
      return Response.json({ error: '缺少有效图片数据' }, { status: 400 });
    }
    if (!apiKey) {
      return Response.json({ error: '未配置 API Key，无法进行图片识读' }, { status: 400 });
    }

    const data = await fetchSearchJson<{
      choices?: Array<{ finish_reason?: string; message?: { content?: unknown } }>;
    }>(apiUrl, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 4096,
        messages: [
          {
            role: 'user',
            content: [
              // 图在前，减少模型先复述长指令的概率
              {
                type: 'image_url',
                image_url: { url: imageDataUrl, detail: 'high' },
              },
              { type: 'text', text: EXTRACT_PROMPT },
            ],
          },
        ],
      }),
      signal: req.signal,
    }, 55_000);
    const choice = data?.choices?.[0];
    const reason = choice?.finish_reason;
    if (reason && !['stop', 'length'].includes(reason)) {
      return Response.json({ error: '图片识读未正常完成，请重试或手工补充。' }, { status: 502 });
    }
    const message = choice?.message;
    // 严禁回退到 reasoning_content：思维链会污染 OCR，进而污染标题与会诊
    const raw = typeof message?.content === 'string' ? message.content.trim() : '';
    const text = sanitizeOcrText(raw);

    if (!text) {
      return Response.json(
        { error: '未识别到有效文字，请换清晰截图或手工粘贴', fileName, model },
        { status: 422 }
      );
    }

    return Response.json({ text, fileName, model, truncated: reason === 'length' });
  } catch (err: unknown) {
    return searchErrorResponse(err, '图片识读');
  }
}
