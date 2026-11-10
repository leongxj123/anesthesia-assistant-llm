/** Client-side multimodal extraction */

import { compressImageFile } from './image-utils';
import { sanitizeOcrText } from './ocr-sanitize';

type PdfJsLib = {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (src: { data: Uint8Array }) => { promise: Promise<PdfDoc> };
};

type PdfDoc = {
  numPages: number;
  getPage: (n: number) => Promise<{
    getTextContent: () => Promise<{ items: Array<{ str?: string }> }>;
  }>;
};

declare global {
  interface Window {
    pdfjsLib?: PdfJsLib;
  }
}

const PDFJS_VERSION = '3.11.174';

function loadScript(src: string, id: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const found = document.getElementById(id) as HTMLScriptElement | null;
    if (found) {
      if (window.pdfjsLib) resolve();
      else {
        found.addEventListener('load', () => resolve());
        found.addEventListener('error', () => reject(new Error('脚本加载失败')));
      }
      return;
    }
    const script = document.createElement('script');
    script.id = id;
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`无法加载 ${src}`));
    document.head.appendChild(script);
  });
}

async function getPdfJs(): Promise<PdfJsLib> {
  if (typeof window === 'undefined') throw new Error('仅浏览器可解析 PDF');
  if (!window.pdfjsLib) {
    await loadScript(
      `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.min.js`,
      'pdfjs-cdn'
    );
  }
  const pdfjs = window.pdfjsLib;
  if (!pdfjs) throw new Error('PDF.js 未就绪');
  pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.worker.min.js`;
  return pdfjs;
}

export async function extractPdfText(file: File): Promise<string> {
  const pdfjs = await getPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data }).promise;
  const maxPages = Math.min(doc.numPages, 20);
  const chunks: string[] = [];

  for (let i = 1; i <= maxPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => item.str || '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) chunks.push(`--- 第${i}页 ---\n${text}`);
  }

  if (chunks.length === 0) {
    return `[PDF: ${file.name}]（未能提取到文本层，可能为扫描件，请改用图片识读或粘贴文字）`;
  }

  const body = chunks.join('\n\n');
  const truncated = body.length > 12000 ? body.slice(0, 12000) + '\n…（已截断）' : body;
  return `[PDF提取: ${file.name}]\n${truncated}`;
}

export async function extractImageText(
  file: File,
  options?: { apiUrl?: string; apiKey?: string; model?: string; signal?: AbortSignal }
): Promise<{ text: string; dataUrl: string }> {
  // 压缩后取 dataUrl 做 Vision，减小请求体
  const { dataUrl } = await compressImageFile(file);

  try {
    const res = await fetch('/api/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageDataUrl: dataUrl,
        fileName: file.name,
        apiUrl: options?.apiUrl,
        apiKey: options?.apiKey,
        model: options?.model || 'deepseek-flash',
      }),
      signal: options?.signal,
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const msg = (err as { error?: string }).error || `HTTP ${res.status}`;
      return {
        text: `[图片: ${file.name}]\n（自动识读失败: ${msg}。请在输入框补充关键检验数值。）`,
        dataUrl,
      };
    }

    const data = (await res.json()) as { text?: string; error?: string };
    // 服务端已 sanitize；客户端再洗一次，防旧缓存/中间层污染
    const text = sanitizeOcrText((data.text || '').trim());
    if (!text) {
      return {
        text: `[图片: ${file.name}]\n（未识别到有效文字，请手工补充关键信息。${data.error ? ` ${data.error}` : ''}）`,
        dataUrl,
      };
    }
    const truncated = text.length > 8000 ? text.slice(0, 8000) + '\n…（已截断）' : text;
    return { text: `[图片OCR: ${file.name}]\n${truncated}`, dataUrl };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    const msg = err instanceof Error ? err.message : '未知错误';
    return { text: `[图片: ${file.name}]\n（识读异常: ${msg}）`, dataUrl };
  }
}
