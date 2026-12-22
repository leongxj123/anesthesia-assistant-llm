/**
 * DeepSeek ASR 约束（https://api-docs.deepseek.com/zh-cn/guides/asr/）：
 * - 仅 16-bit PCM WAV 或 Ogg Opus；WAV 采样率限 8/16/22.05/24/32/44.1/48 kHz
 * - 双声道只识别左声道；最长 120s、最大 8 MiB；非流式
 * 客户端统一编码为单声道 16 kHz 16-bit PCM WAV。
 */

export const ASR_TARGET_SAMPLE_RATE = 16000;
export const ASR_ALLOWED_SAMPLE_RATES = [8000, 16000, 22050, 24000, 32000, 44100, 48000] as const;
export const ASR_MAX_DURATION_SEC = 120;
export const ASR_MAX_BYTES = 8 * 1024 * 1024;

/** 线性重采样到目标采样率 */
export function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate || input.length === 0) return input;
  const ratio = fromRate / toRate;
  const outLen = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const src = i * ratio;
    const i0 = Math.floor(src);
    const i1 = Math.min(i0 + 1, input.length - 1);
    const t = src - i0;
    out[i] = input[i0] * (1 - t) + input[i1] * t;
  }
  return out;
}

/** Float32 [-1,1] → 16-bit PCM WAV Blob */
export function encodeWavPcm16(samples: Float32Array, sampleRate: number): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/** 合并多段 Float32 */
export function concatFloat32(chunks: Float32Array[]): Float32Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/** DeepSeek 文档：双声道只识别左声道；此处取左声道（或唯一声道）再重采样到允许的采样率 */
export function audioBufferToMonoFloat32(
  buffer: AudioBuffer,
  targetRate = ASR_TARGET_SAMPLE_RATE
): { samples: Float32Array; sampleRate: number } {
  // 与官方一致：多声道只用左声道（channel 0）
  const mono = new Float32Array(buffer.getChannelData(0));
  if (buffer.sampleRate === targetRate) {
    return { samples: mono, sampleRate: targetRate };
  }
  return {
    samples: resampleLinear(mono, buffer.sampleRate, targetRate),
    sampleRate: targetRate,
  };
}

/** 浏览器录音 Blob（webm/ogg 等）解码并编码为 ASR 可用 WAV */
export async function blobToAsrWav(
  blob: Blob,
  options?: { maxDurationSec?: number }
): Promise<{ wav: Blob; durationSec: number }> {
  const maxDuration = options?.maxDurationSec ?? ASR_MAX_DURATION_SEC;
  const arrayBuf = await blob.arrayBuffer();
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      : null;
  if (!AudioCtx) throw new Error('当前环境不支持音频解码');

  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
    const { samples, sampleRate } = audioBufferToMonoFloat32(decoded, ASR_TARGET_SAMPLE_RATE);
    const durationSec = samples.length / sampleRate;
    const clipped = durationSec > maxDuration ? samples.slice(0, Math.floor(maxDuration * sampleRate)) : samples;
    const wav = encodeWavPcm16(clipped, sampleRate);
    if (wav.size > ASR_MAX_BYTES) {
      throw new Error(`音频过大（${(wav.size / 1024 / 1024).toFixed(1)}MB），请缩短录音（≤120 秒）`);
    }
    return { wav, durationSec: Math.min(durationSec, maxDuration) };
  } finally {
    await ctx.close().catch(() => undefined);
  }
}
