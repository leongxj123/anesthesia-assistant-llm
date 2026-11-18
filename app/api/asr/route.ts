import { DEEPSEEK_ASR_URL } from '@/lib/constants';

export const runtime = 'edge';

/**
 * DeepSeek 语音识别代理
 * @see https://api-docs.deepseek.com/zh-cn/api/asr
 * @see https://api-docs.deepseek.com/guides/asr/
 */
export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const apiKeyRaw = form.get('apiKey');
    // 与 /api/chat 一致：设置页 Key 优先，否则用 Vercel/本机 DEEPSEEK_API_KEY
    const apiKey =
      (typeof apiKeyRaw === 'string' && apiKeyRaw.trim()) ||
      String(process.env.DEEPSEEK_API_KEY || '').trim() ||
      '';
    const file = form.get('file');

    if (!apiKey) {
      return Response.json(
        {
          error:
            '服务端未读到 DEEPSEEK_API_KEY。请确认 Vercel 变量名正好是 DEEPSEEK_API_KEY，且勾选当前环境（Production/Preview），保存后重新 Deploy',
        },
        { status: 400 }
      );
    }
    if (!(file instanceof Blob) || file.size === 0) {
      return Response.json({ error: '缺少音频文件（file）' }, { status: 400 });
    }
    if (file.size > 8 * 1024 * 1024) {
      return Response.json({ error: '音频超过 8 MiB 上限' }, { status: 413 });
    }

    const filename =
      file instanceof File && file.name
        ? file.name
        : 'speech.wav';

    const upstreamForm = new FormData();
    upstreamForm.append('file', file, filename);

    const upstream = await fetch(DEEPSEEK_ASR_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: upstreamForm,
      signal: req.signal,
    });

    const rawText = await upstream.text();
    if (!upstream.ok) {
      let message = rawText.slice(0, 280);
      try {
        const parsed = JSON.parse(rawText) as { error?: { message?: string } | string };
        if (typeof parsed.error === 'string') message = parsed.error;
        else if (parsed.error && typeof parsed.error === 'object' && parsed.error.message) {
          message = parsed.error.message;
        }
      } catch {
        /* keep slice */
      }
      // 错误码对齐官方指南：https://api-docs.deepseek.com/zh-cn/guides/asr/
      const friendly =
        upstream.status === 400
          ? '音频格式需为 16-bit PCM WAV 或 Ogg Opus，或缺少 file 字段'
          : upstream.status === 408
            ? '音频上传超时（需在 10 分钟内完成），请重试'
            : upstream.status === 413
              ? '音频超过 8 MiB 上限'
              : upstream.status === 429
                ? '同时进行的识别请求过多（上限 50），请稍后再试'
                : upstream.status === 503
                  ? '语音识别服务繁忙，请稍后重试'
                  : upstream.status === 504
                    ? '语音识别超时，请缩短录音后重试'
                    : message || `识别失败 (${upstream.status})`;
      return Response.json(
        { error: friendly, detail: message },
        { status: upstream.status }
      );
    }

    let data: { request_id?: string; text?: string; duration_ms?: number };
    try {
      data = JSON.parse(rawText) as typeof data;
    } catch {
      return Response.json({ error: '识别结果无法解析' }, { status: 502 });
    }

    const text = typeof data.text === 'string' ? data.text.trim() : '';
    if (!text) {
      return Response.json({ error: '未识别到有效语音内容，请靠近麦克风重试' }, { status: 422 });
    }

    return Response.json({
      request_id: data.request_id || '',
      text,
      duration_ms: Number(data.duration_ms) || 0,
    });
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      return Response.json({ error: 'aborted' }, { status: 499 });
    }
    const message = err instanceof Error ? err.message : 'Unknown error';
    return Response.json({ error: message }, { status: 500 });
  }
}
