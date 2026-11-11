'use client';

import {
  useState,
  useRef,
  useCallback,
  useLayoutEffect,
  KeyboardEvent,
  ChangeEvent,
  DragEvent,
} from 'react';
import { extractPdfText, extractImageText } from '@/lib/file-extract';

/** 约 6–7 行 text-sm；再高则框内滚动，避免挤占对话区 */
const TEXTAREA_MAX_HEIGHT = 168;

interface AttachedFile {
  id: string;
  name: string;
  content: string;
  type: string;
  preview?: string;
  status?: 'ready' | 'extracting' | 'error';
  isImage?: boolean;
}

interface ExtractOptions {
  apiUrl?: string;
  apiKey?: string;
  model?: string;
}

export interface SendOptions {
  images?: { name: string; dataUrl: string }[];
}

interface ChatInputProps {
  onSend: (content: string, options?: SendOptions) => void;
  disabled: boolean;
  placeholder: string;
  editingContent?: string | null;
  extractOptions?: ExtractOptions;
  seedContent?: string | null;
  onSeedConsumed?: () => void;
}

const ACCEPTED_TYPES = '.txt,.pdf,.jpg,.jpeg,.png,.webp';
const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];
const TEXT_EXTENSIONS = ['txt'];
const MAX_ATTACHMENTS = 12;
const MAX_TXT_BYTES = 2 * 1024 * 1024; // 2MB
const MAX_PDF_BYTES = 15 * 1024 * 1024; // 15MB
const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8MB

function maxBytesForExt(ext: string): number {
  if (TEXT_EXTENSIONS.includes(ext)) return MAX_TXT_BYTES;
  if (ext === 'pdf') return MAX_PDF_BYTES;
  if (IMAGE_EXTENSIONS.includes(ext)) return MAX_IMAGE_BYTES;
  return MAX_PDF_BYTES;
}

function formatSizeMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)}MB`;
}

function getExtension(filename: string): string {
  return filename.split('.').pop()?.toLowerCase() ?? '';
}

function newFileId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export default function ChatInput({
  onSend,
  disabled,
  placeholder,
  editingContent,
  extractOptions,
  seedContent,
  onSeedConsumed,
}: ChatInputProps) {
  const [value, setValue] = useState('');
  const [files, setFiles] = useState<AttachedFile[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [seenEditing, setSeenEditing] = useState(editingContent);
  const [seenSeed, setSeenSeed] = useState(seedContent);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortMapRef = useRef<Map<string, AbortController>>(new Map());
  const dragDepthRef = useRef(0);

  // 渲染中同步外部注入文案（React 推荐写法，避免 effect 内 setState）
  if (editingContent !== seenEditing) {
    setSeenEditing(editingContent);
    if (editingContent != null) {
      setValue(editingContent);
    }
  }

  if (seedContent !== seenSeed) {
    setSeenSeed(seedContent);
    if (seedContent != null && seedContent !== '') {
      setValue(seedContent);
      onSeedConsumed?.();
    }
  }

  const autoGrow = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    // 先置 auto 再量 scrollHeight，删除文字时也能回缩
    el.style.height = 'auto';
    const next = Math.min(el.scrollHeight, TEXTAREA_MAX_HEIGHT);
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight > TEXTAREA_MAX_HEIGHT ? 'auto' : 'hidden';
  }, []);

  // 含样例注入 / 编辑回填 / 粘贴：凡 value 变化都同步高度
  useLayoutEffect(() => {
    autoGrow();
  }, [value, autoGrow]);

  const buildMessage = useCallback((text: string, attached: AttachedFile[]): string => {
    if (attached.length === 0) return text;
    const fileSection = attached.map((f) => f.content).join('\n\n');
    const parts = ['[患者资料]', fileSection];
    if (text) {
      parts.push('', '[用户输入]', text);
    }
    return parts.join('\n');
  }, []);

  const removeFile = useCallback((id: string) => {
    const controller = abortMapRef.current.get(id);
    if (controller) {
      controller.abort();
      abortMapRef.current.delete(id);
    }
    setFiles((prev) => prev.filter((f) => f.id !== id));
  }, []);

  const clearAllFiles = useCallback(() => {
    for (const controller of abortMapRef.current.values()) {
      controller.abort();
    }
    abortMapRef.current.clear();
    setFiles([]);
    setExtracting(false);
  }, []);

  const handleSend = useCallback(() => {
    const trimmed = value.trim();
    const readyFiles = files.filter((f) => f.status === 'ready');
    if ((!trimmed && readyFiles.length === 0) || disabled || extracting) return;
    if (files.some((f) => f.status === 'extracting')) return;

    const message = buildMessage(trimmed, readyFiles);
    const images = readyFiles
      .filter((f) => f.isImage && f.preview)
      .map((f) => ({ name: f.name, dataUrl: f.preview! }));

    onSend(message, images.length > 0 ? { images } : undefined);
    setValue('');
    clearAllFiles();
  }, [value, files, disabled, extracting, onSend, buildMessage, clearAllFiles]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend]
  );

  const ingestFiles = useCallback(
    async (list: File[]) => {
      if (list.length === 0 || disabled) return;

      setExtracting(true);

      const canAddMore = () =>
        new Promise<boolean>((resolve) => {
          setFiles((prev) => {
            resolve(prev.length < MAX_ATTACHMENTS);
            return prev;
          });
        });

      for (const file of list) {
        if (!(await canAddMore())) break;

        const ext = getExtension(file.name);
        const id = newFileId();
        const limit = maxBytesForExt(ext);
        if (file.size > limit) {
          setFiles((prev) => {
            if (prev.length >= MAX_ATTACHMENTS) return prev;
            return [
              ...prev,
              {
                id,
                name: file.name,
                content: `[文件: ${file.name}]（超过大小上限 ${formatSizeMb(limit)}，当前 ${formatSizeMb(file.size)}，请压缩后重试）`,
                type: file.type || 'application/octet-stream',
                status: 'error',
                isImage: IMAGE_EXTENSIONS.includes(ext),
              },
            ];
          });
          continue;
        }

        if (TEXT_EXTENSIONS.includes(ext)) {
          const text = await file.text();
          setFiles((prev) => {
            if (prev.length >= MAX_ATTACHMENTS) return prev;
            return [
              ...prev,
              { id, name: file.name, content: text, type: file.type || 'text/plain', status: 'ready' },
            ];
          });
          continue;
        }

        if (ext === 'pdf') {
          setFiles((prev) => {
            if (prev.length >= MAX_ATTACHMENTS) return prev;
            return [
              ...prev,
              {
                id,
                name: file.name,
                content: `[PDF解析中: ${file.name}]`,
                type: file.type || 'application/pdf',
                status: 'extracting',
              },
            ];
          });
          try {
            const content = await extractPdfText(file);
            setFiles((prev) =>
              prev.map((f) => (f.id === id ? { ...f, content, status: 'ready' as const } : f))
            );
          } catch (err) {
            if (err instanceof Error && err.name === 'AbortError') continue;
            const msg = err instanceof Error ? err.message : '解析失败';
            setFiles((prev) =>
              prev.map((f) =>
                f.id === id
                  ? {
                      ...f,
                      content: `[PDF: ${file.name}]（提取失败: ${msg}）`,
                      status: 'error' as const,
                    }
                  : f
              )
            );
          }
          continue;
        }

        if (IMAGE_EXTENSIONS.includes(ext)) {
          const controller = new AbortController();
          abortMapRef.current.set(id, controller);

          let localPreview = '';
          try {
            localPreview = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result || ''));
              reader.onerror = () => reject(new Error('预览失败'));
              reader.readAsDataURL(file);
            });
          } catch {
            localPreview = '';
          }

          setFiles((prev) => {
            if (prev.length >= MAX_ATTACHMENTS) return prev;
            return [
              ...prev,
              {
                id,
                name: file.name,
                content: `[图片识读中: ${file.name}]`,
                type: file.type || 'image/*',
                status: 'extracting',
                isImage: true,
                preview: localPreview || undefined,
              },
            ];
          });

          try {
            const { text, dataUrl } = await extractImageText(file, {
              apiUrl: extractOptions?.apiUrl,
              apiKey: extractOptions?.apiKey,
              // Vision OCR 固定走 flash；允许 extractOptions 覆盖便于测试
              model: extractOptions?.model || 'deepseek-flash',
              signal: controller.signal,
            });
            abortMapRef.current.delete(id);
            setFiles((prev) =>
              prev.map((f) =>
                f.id === id
                  ? {
                      ...f,
                      content: text,
                      preview: dataUrl || f.preview,
                      status: text.includes('失败') || text.includes('异常') ? 'error' : 'ready',
                    }
                  : f
              )
            );
          } catch (err) {
            abortMapRef.current.delete(id);
            if (err instanceof Error && err.name === 'AbortError') {
              continue;
            }
            const msg = err instanceof Error ? err.message : '识读失败';
            setFiles((prev) =>
              prev.map((f) =>
                f.id === id
                  ? {
                      ...f,
                      content: `[图片: ${file.name}]\n（识读异常: ${msg}）`,
                      status: 'error' as const,
                    }
                  : f
              )
            );
          }
          continue;
        }

        setFiles((prev) => {
          if (prev.length >= MAX_ATTACHMENTS) return prev;
          return [
            ...prev,
            {
              id,
              name: file.name,
              content: `[文件: ${file.name}]（仅支持 txt/pdf/图片，请改用支持的格式或粘贴文字）`,
              type: file.type,
              status: 'error',
            },
          ];
        });
      }
      setExtracting(false);
    },
    [disabled, extractOptions]
  );

  const handleFileChange = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const selected = e.target.files;
      if (!selected) return;
      const list = Array.from(selected);
      e.target.value = '';
      await ingestFiles(list);
    },
    [ingestFiles]
  );

  const handleDragEnter = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (disabled || files.length >= MAX_ATTACHMENTS) return;
      if (![...e.dataTransfer.types].includes('Files')) return;
      dragDepthRef.current += 1;
      setDragOver(true);
    },
    [disabled, files.length]
  );

  const handleDragLeave = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragOver(false);
  }, []);

  const handleDragOver = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (disabled || files.length >= MAX_ATTACHMENTS) {
        e.dataTransfer.dropEffect = 'none';
        return;
      }
      e.dataTransfer.dropEffect = 'copy';
    },
    [disabled, files.length]
  );

  const handleDrop = useCallback(
    async (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      dragDepthRef.current = 0;
      setDragOver(false);
      if (disabled || files.length >= MAX_ATTACHMENTS) return;
      const list = Array.from(e.dataTransfer.files || []);
      await ingestFiles(list);
    },
    [disabled, files.length, ingestFiles]
  );

  const hasExtracting = files.some((f) => f.status === 'extracting');
  const readyCount = files.filter((f) => f.status === 'ready').length;
  const errorCount = files.filter((f) => f.status === 'error').length;
  const canSend = !(disabled || extracting || hasExtracting) && (value.trim().length > 0 || readyCount > 0);
  const imageFiles = files.filter((f) => f.isImage);
  const otherFiles = files.filter((f) => !f.isImage);

  return (
    <div
      className="relative space-y-2"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {dragOver && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl border-2 border-dashed border-blue-400 bg-blue-50/90 dark:border-blue-500 dark:bg-blue-950/80">
          <p className="text-sm font-medium text-blue-700 dark:text-blue-200">
            松开以上传 .txt / PDF / 图片
          </p>
        </div>
      )}
      {files.length > 0 && (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/50">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              已选 {files.length} 个附件
              {readyCount > 0 ? ` · ${readyCount} 可用` : ''}
              {errorCount > 0 ? ` · ${errorCount} 失败可删` : ''}
              {hasExtracting ? ' · 识读中也可点 × 删除' : ''}
              <span className="text-slate-400">（最多 {MAX_ATTACHMENTS} 个）</span>
            </p>
            <button
              type="button"
              onClick={clearAllFiles}
              className="shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              全部清除
            </button>
          </div>

          {imageFiles.length > 0 && (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
              {imageFiles.map((f) => (
                <div
                  key={f.id}
                  className={`group relative overflow-hidden rounded-lg border bg-white dark:bg-slate-900 ${
                    f.status === 'error'
                      ? 'border-amber-300 dark:border-amber-700'
                      : f.status === 'extracting'
                        ? 'border-blue-300 dark:border-blue-700'
                        : 'border-slate-200 dark:border-slate-600'
                  }`}
                >
                  {f.preview ? (
                    // data URL 预览，next/image 不适用
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={f.preview} alt={f.name} className="aspect-square w-full object-cover" />
                  ) : (
                    <div className="flex aspect-square items-center justify-center bg-slate-100 text-[10px] text-slate-400 dark:bg-slate-800">
                      图片
                    </div>
                  )}
                  {f.status === 'extracting' && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/35 text-[10px] font-medium text-white">
                      识读中…
                    </div>
                  )}
                  {f.status === 'error' && (
                    <div className="absolute inset-x-0 bottom-0 bg-amber-500/90 px-1 py-0.5 text-center text-[9px] text-white">
                      失败
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => removeFile(f.id)}
                    className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-white shadow transition-colors hover:bg-red-600"
                    aria-label={`删除图片 ${f.name}`}
                    title="删除这张图"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5">
                      <path d="M5.28 4.22a.75.75 0 0 0-1.06 1.06L6.94 8l-2.72 2.72a.75.75 0 1 0 1.06 1.06L8 9.06l2.72 2.72a.75.75 0 1 0 1.06-1.06L9.06 8l2.72-2.72a.75.75 0 0 0-1.06-1.06L8 6.94 5.28 4.22Z" />
                    </svg>
                  </button>
                  <p className="truncate px-1 py-0.5 text-[10px] text-slate-500 dark:text-slate-400" title={f.name}>
                    {f.name}
                  </p>
                </div>
              ))}
            </div>
          )}

          {otherFiles.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {otherFiles.map((f) => (
                <div
                  key={f.id}
                  className={`flex items-center gap-1.5 rounded-full border py-1 pl-2.5 pr-1 text-xs ${
                    f.status === 'extracting'
                      ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300'
                      : f.status === 'error'
                        ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/30'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5 shrink-0 text-slate-400">
                    <path d="M3.5 2A1.5 1.5 0 0 0 2 3.5v9A1.5 1.5 0 0 0 3.5 14h9a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 12.5 5H7.621a1.5 1.5 0 0 1-1.06-.44L5.44 3.44A1.5 1.5 0 0 0 4.38 3H3.5Z" />
                  </svg>
                  <span className="max-w-[160px] truncate">
                    {f.status === 'extracting' ? `解析中… ${f.name}` : f.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeFile(f.id)}
                    className="flex h-5 w-5 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-950/50"
                    aria-label={`移除 ${f.name}`}
                    title="删除"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5">
                      <path d="M5.28 4.22a.75.75 0 0 0-1.06 1.06L6.94 8l-2.72 2.72a.75.75 0 1 0 1.06 1.06L8 9.06l2.72 2.72a.75.75 0 1 0 1.06-1.06L9.06 8l2.72-2.72a.75.75 0 0 0-1.06-1.06L8 6.94 5.28 4.22Z" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div
        className={`flex items-end gap-2 rounded-xl border bg-white px-3 py-2 shadow-sm focus-within:ring-1 dark:bg-slate-800 ${
          dragOver
            ? 'border-blue-400 focus-within:border-blue-400 focus-within:ring-blue-300 dark:border-blue-500'
            : 'border-slate-200 focus-within:border-slate-400 focus-within:ring-slate-300 dark:border-slate-600 dark:focus-within:border-slate-500'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_TYPES}
          multiple
          onChange={handleFileChange}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={disabled || files.length >= MAX_ATTACHMENTS}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-slate-700"
          aria-label="添加附件（可多选图片）"
          title="可多选：病历 PDF / 检验单图片（传错可删）"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5">
            <path
              fillRule="evenodd"
              d="M15.621 4.379a3.5 3.5 0 0 0-4.95 0l-6.5 6.5a2.25 2.25 0 1 0 3.182 3.182l5.25-5.25a.75.75 0 0 1 1.06 1.06l-5.25 5.25a3.75 3.75 0 1 1-5.303-5.303l6.5-6.5a5 5 0 0 1 7.071 7.071l-6.5 6.5a3.25 3.25 0 0 1-4.596-4.596l5.25-5.25a.75.75 0 0 1 1.06 1.06l-5.25 5.25a1.75 1.75 0 0 0 2.475 2.475l6.5-6.5a3.5 3.5 0 0 0 0-4.95Z"
              clipRule="evenodd"
            />
          </svg>
        </button>

        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={hasExtracting ? '正在解析附件…可先删除传错的文件' : placeholder}
          disabled={disabled}
          rows={1}
          className="max-h-[168px] min-h-[36px] flex-1 resize-none overflow-y-auto bg-transparent py-1.5 text-sm leading-5 text-slate-800 outline-none placeholder:text-slate-400 disabled:opacity-50 dark:text-slate-200 dark:placeholder:text-slate-500"
        />

        <button
          type="button"
          onClick={handleSend}
          disabled={!canSend}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          aria-label="发送"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
            <path d="M3.105 3.105a.75.75 0 0 1 .814-.18l13.5 5.25a.75.75 0 0 1 0 1.394l-13.5 5.25a.75.75 0 0 1-1.012-.884L4.69 10 2.907 5.265a.75.75 0 0 1 .198-.684Z" />
            <path d="M5.25 10.25h8v-.5h-8v.5Z" />
          </svg>
        </button>
      </div>
      <p className="px-1 text-[11px] leading-relaxed text-slate-400 dark:text-slate-500">
        <span className="sm:hidden">发送 / 换行 · 可上传附件（注意脱敏）</span>
        <span className="hidden sm:inline">
          Enter 发送 · Shift+Enter 换行 · 可拖拽或点回形针上传 .txt(≤{formatSizeMb(MAX_TXT_BYTES)}) / PDF(≤
          {formatSizeMb(MAX_PDF_BYTES)}) / 图片(≤{formatSizeMb(MAX_IMAGE_BYTES)})，最多 {MAX_ATTACHMENTS}{' '}
          个。请注意病历脱敏。
        </span>
      </p>
    </div>
  );
}
