/** Client-side multimodal extraction */

import pdfjsPackage from 'pdfjs-dist/package.json';
import { compressImageFile } from './image-utils';
import { sanitizeOcrText } from './ocr-sanitize';
import { withSearchTimeout, SearchRequestError } from './search-request';

export type ExtractionResult =
  | { status: 'ready'; text: string; note?: undefined }
  | { status: 'partial'; text: string; note: string }
  | { status: 'error'; text: ''; note: string };

export interface PdfScan {
  source: File;
  pageCount: number;
  includedScans: number[];
  pages: number[];
  localPages: Record<number, string>;
  notices: string[];
  results: Partial<Record<number, ExtractionResult>>;
}

type PdfResult = (ExtractionResult | { status: 'review'; text: string; note: string }) & { scan?: PdfScan };
type VisionOptions = { apiUrl?: string; apiKey?: string; model?: string; signal?: AbortSignal };
const MAX_SCAN_BATCH = 3;
const MAX_PDF_PAGES = 20;
const MAX_PDF_CHARS = 12_000;
const MAX_IMAGE_CHARS = 8_000;

function failed(note: string): ExtractionResult {
  return { status: 'error', text: '', note };
}

type PdfJsLib = {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (src: Parameters<typeof import('pdfjs-dist').getDocument>[0]) => {
    promise: Promise<PdfDoc>;
    destroy: () => Promise<void>;
  };
};

type PdfDoc = {
  numPages: number;
  getPage: (page: number) => Promise<{
    getTextContent: () => Promise<{ items: Array<{ str?: string }> }>;
    getViewport?: import('pdfjs-dist').PDFPageProxy['getViewport'];
    render?: import('pdfjs-dist').PDFPageProxy['render'];
  }>;
};

declare global {
  interface Window {
    pdfjsLib?: PdfJsLib;
  }
}

const PDFJS_BASE = `/pdfjs/${pdfjsPackage.version}/`;
let loadingPdf: Promise<void> | undefined;

function loadPdfScript(): Promise<void> {
  if (!loadingPdf) {
    loadingPdf = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      const timer = setTimeout(() => finish(false), 15_000);
      function finish(ok: boolean) {
        clearTimeout(timer);
        script.onload = script.onerror = null;
        if (ok && window.pdfjsLib) {
          resolve();
        } else {
          script.remove();
          reject(new Error('未能加载 PDF 解析工具，请检查网络并重试。'));
        }
      }
      script.type = 'module';
      script.src = `${PDFJS_BASE}pdf.min.mjs`;
      script.async = true;
      script.onload = () => finish(true);
      script.onerror = () => finish(false);
      document.head.appendChild(script);
    }).finally(() => { loadingPdf = undefined; });
  }
  return loadingPdf;
}

async function getPdfJs(): Promise<PdfJsLib> {
  if (typeof window === 'undefined') throw new Error('仅浏览器可解析 PDF');
  if (!window.pdfjsLib) {
    await loadPdfScript();
  }
  const pdfjs = window.pdfjsLib;
  if (!pdfjs) throw new Error('PDF.js 未就绪');
  pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}pdf.worker.min.mjs`;
  return pdfjs;
}

export function extractPdfText(file: File, signal?: AbortSignal): Promise<PdfResult> {
  return withPdf(file, signal, (doc) => readPdfPages(doc, file, signal));
}

async function withPdf(
  file: File, signal: AbortSignal | undefined, read: (doc: PdfDoc) => Promise<PdfResult>
): Promise<PdfResult> {
  signal?.throwIfAborted();
  let pdfjs: PdfJsLib;
  try {
    pdfjs = await getPdfJs();
  } catch {
    signal?.throwIfAborted();
    return failed('PDF 解析工具加载失败，请检查网络后重试。');
  }
  signal?.throwIfAborted();
  const data = new Uint8Array(await file.arrayBuffer());
  signal?.throwIfAborted();
  // Worker 内部 fetch 以 worker 自身为基准，需要完整的同源资源地址。
  const base = window.location?.origin ? new URL(PDFJS_BASE, window.location.origin).href : PDFJS_BASE;
  const task = pdfjs.getDocument({
    data,
    cMapUrl: `${base}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}standard_fonts/`,
    wasmUrl: `${base}wasm/`,
    isEvalSupported: false,
  });
  const destroy = () => { void task.destroy().catch(() => {}); };
  signal?.addEventListener('abort', destroy, { once: true });
  try {
    const doc = await task.promise;
    return await read(doc);
  } finally {
    signal?.removeEventListener('abort', destroy);
    if (!signal?.aborted) destroy();
  }
}

async function readPdfPages(doc: PdfDoc, file: File, signal?: AbortSignal): Promise<PdfResult> {
  const maxPages = Math.min(doc.numPages, MAX_PDF_PAGES);
  const emptyPages: number[] = [];
  const damagedPages: number[] = [];
  const localPages: Record<number, string> = {};
  let localLength = 0;

  for (let i = 1; i <= maxPages; i++) {
    signal?.throwIfAborted();
    let text = '';
    try {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      text = content.items
        .map((item) => item.str || '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
    } catch {
      // 解析报错不能证明该页没有文字层，不把此页纳入图片识读。
      signal?.throwIfAborted();
      damagedPages.push(i);
      continue;
    }
    signal?.throwIfAborted();
    if (text) {
      const chunk = `--- 第${i}页 ---\n${text}`;
      if (localLength) localLength += 2;
      if (localLength < MAX_PDF_CHARS) localPages[i] = chunk.slice(0, MAX_PDF_CHARS - localLength);
      localLength += chunk.length;
    } else emptyPages.push(i);
  }

  const body = Object.values(localPages).join('\n\n');
  const notices: string[] = [];
  if (doc.numPages > maxPages) notices.push(`共 ${doc.numPages} 页，仅处理前 ${maxPages} 页`);
  if (damagedPages.length) notices.push(`第 ${damagedPages.join('、')} 页解析失败`);
  if (localLength > MAX_PDF_CHARS) notices.push(`文字仅保留前 ${MAX_PDF_CHARS} 字符`);
  const text = body ? `[PDF提取: ${file.name}，共 ${doc.numPages} 页]\n${body}` : '';
  if (emptyPages.length) {
    return scanResult({ source: file, pageCount: doc.numPages, includedScans: [],
      pages: emptyPages, localPages, notices, results: {} });
  }
  if (!text) return failed(notices.join('。') || '未提取到文字，请改传清晰截图或粘贴文字。');
  return notices.length ? { status: 'partial', text, note: notices.join('。') } : { status: 'ready', text };
}

function scanLimitReached(scan: PdfScan) {
  return scan.pages.reduce((sum, page) => sum + (scan.results[page]?.text.length ?? 0), 0) >= MAX_PDF_CHARS;
}

/** 每轮需用户确认具体页码。已识读页不重复发送，优先处理从未尝试的页。 */
export function scanTargets(scan: PdfScan) {
  if (scanLimitReached(scan)) return [];
  const unread = scan.pages.filter((n) => !scan.results[n]);
  const failedPages = scan.pages.filter((n) => scan.results[n]?.status === 'error');
  return (unread.length ? unread : failedPages).slice(0, MAX_SCAN_BATCH);
}

function scanResult(scan: PdfScan): PdfResult {
  const notes = [...scan.notices];
  const unread = scan.pages.filter((n) => !scan.results[n]);
  if (unread.length) {
    notes.push(`第 ${unread.join('、')} 页未取得文字，${scanLimitReached(scan)
      ? '已达到扫描文字上限，请分开上传' : '可按需识读扫描页'}`);
  }
  const parts = { ...scan.localPages };
  const includedScans: number[] = [];
  let remaining = MAX_PDF_CHARS;
  for (const n of scan.pages) {
    const result = scan.results[n];
    if (!result) continue;
    if (result.status === 'error') {
      notes.push(`第 ${n} 页识读失败，${result.note}`);
      continue;
    }
    if (result.note) notes.push(`第 ${n} 页，${result.note}`);
    if (remaining > 0) {
      parts[n] = `--- 第${n}页（图片识读）---\n${result.text.slice(0, remaining)}`;
      includedScans.push(n);
    }
    if (result.text.length > remaining) notes.push(`第 ${n} 页${remaining ? '仅保留部分文字' : '未纳入正文'}，扫描文字累计达到 ${MAX_PDF_CHARS} 字符上限`);
    remaining = Math.max(0, remaining - result.text.length);
  }
  // 正整数页码键按数值顺序枚举，后补的扫描页也回到原来的位置。
  const body = Object.values(parts).join('\n\n');
  if (!body) return { ...failed(notes.join('。')), scan };
  const status = notes.length ? 'partial' : 'review';
  if (remaining < MAX_PDF_CHARS) {
    notes.push('扫描页由视觉模型识读，请对照原件核实数字、单位和药名');
  }
  return { status, text: `[PDF提取: ${scan.source.name}，共 ${scan.pageCount} 页]\n${body}`,
    note: notes.join('。'), scan: { ...scan, includedScans } };
}

async function renderScanPage(doc: PdfDoc, pageNumber: number, signal: AbortSignal) {
  const page = await doc.getPage(pageNumber);
  signal.throwIfAborted();
  if (!page.getViewport || !page.render) throw new Error('PDF 解析工具无法渲染此页');
  const original = page.getViewport({ scale: 1 });
  const scale = 1600 / Math.max(original.width, original.height);
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('页面尺寸无效');
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(1600, Math.max(1, Math.round(viewport.width)));
  canvas.height = Math.min(1600, Math.max(1, Math.round(viewport.height)));
  const task = page.render({ canvas, viewport, background: 'white' });
  const cancel = () => task.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    await task.promise;
    signal.throwIfAborted();
    for (const quality of [0.88, 0.76, 0.62]) {
      const url = canvas.toDataURL('image/jpeg', quality);
      if (url.startsWith('data:image/jpeg;base64,') && url.length <= 2_500_000) return url;
    }
    throw new Error('页面图片过大');
  } finally {
    signal.removeEventListener('abort', cancel);
    canvas.width = canvas.height = 0;
  }
}

export async function readScannedPages(
  initial: PdfScan, options: VisionOptions & { signal: AbortSignal },
  onProgress: (page: number, result?: PdfResult) => void
) {
  const { signal } = options;
  const targets = scanTargets(initial);
  if (!targets.length) return;
  let scan = initial;
  const outcome = await withPdf(initial.source, signal, async (doc) => {
    for (const page of targets) {
      signal.throwIfAborted();
      if (scanLimitReached(scan)) break;
      onProgress(page);
      let result: ExtractionResult;
      try {
        const url = await renderScanPage(doc, page, signal);
        signal.throwIfAborted();
        result = await recognizeImage(url, `page-${page}.jpg`, options, false);
      } catch {
        signal.throwIfAborted();
        result = failed('无法生成页面图片，请改传清晰截图。');
      }
      signal.throwIfAborted();
      scan = { ...scan, results: { ...scan.results, [page]: result } };
      onProgress(page, scanResult(scan));
    }
    return scanResult(scan);
  });
  if (!outcome.scan) throw new Error('PDF 加载失败');
}

export function imageTextResult(filename: string | null, raw: unknown, truncated = false): ExtractionResult {
  const content = typeof raw === 'string' ? sanitizeOcrText(raw.trim()) : '';
  if (!content.replace(/【不清】/g, '').trim()) {
    return failed('没有识别到有效文字，请重试或换用更清晰的图片。');
  }
  const text = (filename ? `[图片OCR: ${filename}]\n` : '') + content.slice(0, MAX_IMAGE_CHARS);
  if (content.length > MAX_IMAGE_CHARS || truncated) {
    const note = content.length > MAX_IMAGE_CHARS
      ? `图片识读文字仅保留前 ${MAX_IMAGE_CHARS} 字符，请核对遗漏内容。`
      : '图片识读达到模型长度上限，请核对遗漏内容。';
    return { status: 'partial', text, note };
  }
  if (content.includes('【不清】')) {
    return { status: 'partial', text, note: '图片中有未看清的文字，已标为【不清】，请核对并补充。' };
  }
  return { status: 'ready', text };
}

export async function extractImageText(
  file: File,
  options?: VisionOptions
): Promise<ExtractionResult & { dataUrl: string }> {
  options?.signal?.throwIfAborted();
  const { dataUrl } = await compressImageFile(file);
  options?.signal?.throwIfAborted();
  return { ...await recognizeImage(dataUrl, file.name, options), dataUrl };
}

async function recognizeImage(
  dataUrl: string, fileName: string, options?: VisionOptions, includeName = true
): Promise<ExtractionResult> {
  try {
    return await withSearchTimeout(options?.signal, 60_000, async (signal) => {
      const res = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: dataUrl, fileName, apiUrl: options?.apiUrl,
          apiKey: options?.apiKey, model: options?.model || 'deepseek-flash',
        }),
        signal,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.error) {
        return failed(typeof data?.error === 'string' && data.error.trim()
          ? data.error.slice(0, 140) : `图片识读失败（HTTP ${res.status}），请重试。`);
      }
      return imageTextResult(includeName ? fileName : null, data?.text, data?.truncated === true);
    });
  } catch (err) {
    options?.signal?.throwIfAborted();
    return failed(err instanceof SearchRequestError && err.status === 504
      ? '图片识读超时，请重试。' : '图片识读连接中断，请重试。');
  }
}
