import { extractImageText, extractPdfText, readScannedPages, type PdfScan } from './file-extract';

export const MAX_ATTACHMENTS = 12;
const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];
export const ACCEPTED_TYPES = ['txt', 'pdf', ...IMAGE_EXTENSIONS].map((ext) => '.' + ext).join(',');

export type DraftAttachment = {
  id: string;
  name: string;
  status: 'ready' | 'partial' | 'review';
  content: string;
  preview?: string;
  scan?: PdfScan;
  note?: string;
  acknowledged?: boolean;
};

export type PendingAttachment = {
  id: string;
  name: string;
  status: 'extracting' | 'error';
  file: File;
  preview?: string;
  scan?: PdfScan;
  note?: string;
  retryable?: boolean;
};

export type Attachment = DraftAttachment | PendingAttachment;

export function isDraftAttachment(file: Attachment): file is DraftAttachment {
  return file.status === 'ready' || file.status === 'partial' || file.status === 'review';
}

export function isUsable(file: Attachment): file is DraftAttachment & ({ status: 'ready' } | { acknowledged: true }) {
  return isDraftAttachment(file) && (file.status === 'ready' || file.acknowledged === true);
}

export function isSendKey(event: {
  key: string; shiftKey: boolean; isComposing: boolean; keyCode: number; repeat: boolean;
}, touchOrSmallScreen: boolean) {
  return event.key === 'Enter' && !event.shiftKey && !event.repeat && !event.isComposing &&
    event.keyCode !== 229 && !touchOrSmallScreen;
}

export function buildSubmission(value: string, files: Attachment[], formPrompt?: string) {
  if (!files.every(isUsable)) return null;
  const question = value.trim();
  if (!files.length) {
    const content = question || formPrompt?.trim();
    return content ? { content, images: [] } : null;
  }
  const parts = ['[患者资料]', ...files.map((item) =>
    item.status === 'partial' ? `${item.content}\n[附件读取不完整] ${item.note}`
      : item.status === 'review' ? `${item.content}\n[图片识读提示] ${item.note}` : item.content
  )];
  const scans = files.flatMap(item => item.scan ? [item.scan] : []);
  if (scans.length) {
    const count = scans.reduce((sum, scan) => sum + scan.includedScans.length, 0);
    const index = scans.map(({ source, pageCount, includedScans }) =>
      `- ${source.name}（共 ${pageCount} 页）纳入的图片识读页为${includedScans.length ? '第 ' + includedScans.join('、') + ' 页' : '无'}`
    );
    parts.push([`[PDF 页码核对表] 本次共纳入 ${count} 页图片识读文字，页码按文件分别计算。`, ...index].join('\n'));
  }
  if (question) parts.push('[用户输入]', question);
  const images = files.flatMap((item) =>
    item.preview ? [{ name: item.name, dataUrl: item.preview }] : []
  );
  return { content: parts.join('\n\n'), images };
}

export async function readAttachment(
  item: PendingAttachment,
  signal: AbortSignal,
  options?: { apiUrl?: string; apiKey?: string; model?: string }
): Promise<Attachment> {
  signal.throwIfAborted();
  const { file, id, name } = item;
  const ext = name.split('.').pop()?.toLowerCase() || '';
  const isImage = IMAGE_EXTENSIONS.includes(ext);
  const error = (note: string, retryable = true, preview?: string): PendingAttachment =>
    ({ id, file, name, status: 'error', note, retryable, preview });
  if (!isImage && ext !== 'pdf' && ext !== 'txt') {
    return error('不支持该格式。请改传 TXT、PDF、JPG、PNG 或 WebP。', false);
  }
  const limit = isImage ? 8 : ext === 'pdf' ? 15 : 2;
  if (file.size > limit * 1024 * 1024) {
    return error(`文件超过 ${limit} MB，请压缩后重新选择。`, false);
  }
  try {
    if (ext === 'txt') {
      const content = await file.text();
      signal.throwIfAborted();
      return content.trim() ? { id, name, status: 'ready', content } : error('文件没有可用文字，请检查文件。', false);
    }
    const result = isImage
      ? await extractImageText(file, { ...options, signal })
      : await extractPdfText(file, signal);
    signal.throwIfAborted();
    const preview = 'dataUrl' in result && typeof result.dataUrl === 'string' ? result.dataUrl : undefined;
    const scan = 'scan' in result ? result.scan : undefined;
    if (result.status === 'error') return { ...error(result.note, !scan, preview), scan };
    return { id, name, status: result.status, content: result.text, note: result.note, preview, scan };
  } catch {
    signal.throwIfAborted();
    return error(ext === 'pdf' ? 'PDF 解析失败。请检查文件是否加密，或换用截图。' : '文件读取失败，请重试。');
  }
}

export async function scanAttachment(
  attachment: Attachment, signal: AbortSignal,
  options: { apiUrl?: string; apiKey?: string; model?: string } | undefined,
  onProgress: (page: number, attachment?: Attachment) => void
) {
  const { id, name, scan } = attachment;
  if (!scan) return;
  await readScannedPages(scan, { ...options, signal }, (page, result) => {
    if (!result) return onProgress(page);
    const common = { id, name, scan: result.scan, note: result.note };
    onProgress(page, result.status === 'error'
      ? { ...common, status: 'error', file: scan.source }
      : { ...common, status: result.status, content: result.text });
  });
}
