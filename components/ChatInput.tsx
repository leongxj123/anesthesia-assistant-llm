'use client';

import {
  useState,
  useRef,
  useCallback,
  useLayoutEffect,
  useEffect,
  KeyboardEvent,
  ChangeEvent,
  DragEvent,
} from 'react';
import {
  ACCEPTED_TYPES, MAX_ATTACHMENTS, buildSubmission, isDraftAttachment, isSendKey,
  isUsable, readAttachment, scanAttachment, type Attachment, type DraftAttachment, type PendingAttachment,
} from '@/lib/composer';
import AttachmentTray from './AttachmentTray';
export type { DraftAttachment } from '@/lib/composer';
import { ASR_MAX_DURATION_SEC, blobToAsrWav } from '@/lib/audio-wav';

/** 约 6–7 行 text-sm；再高则框内滚动，避免挤占对话区 */
const TEXTAREA_MAX_HEIGHT = 168;

type VoicePhase = 'idle' | 'requesting' | 'recording' | 'transcribing';

interface ExtractOptions {
  apiUrl?: string;
  apiKey?: string;
  model?: string;
}

interface AsrOptions {
  apiKey?: string;
}

export interface SendOptions {
  images?: { name: string; dataUrl: string }[];
}

interface ChatInputProps {
  onSend: (content: string, options?: SendOptions) => void;
  disabled: boolean;
  placeholder: string;
  editingContent?: string | null;
  onCancelEdit?: () => void;
  extractOptions?: ExtractOptions;
  asrOptions?: AsrOptions;
  seedContent?: string | null;
  onSeedConsumed?: () => void;
  initialDraft?: string;
  onDraftChange?: (text: string) => void;
  initialDraftFiles?: DraftAttachment[];
  onDraftFilesChange?: (files: DraftAttachment[]) => void;
  onPendingChange?: (pending: boolean) => void;
  formPrompt?: string;
  fileInputId?: string;
}

/** 过短录音几乎无法识别，直接拦截避免白跑一次请求 */
const ASR_MIN_DURATION_MS = 500;

function formatRecordTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function pickRecorderMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  return candidates.find((t) => MediaRecorder.isTypeSupported(t));
}

/** 听写追加：中文/标点后不加空格，英文词之间才补空格 */
function joinTranscript(prev: string, next: string): string {
  if (!prev.trim()) return next;
  if (/\s$/.test(prev)) return `${prev}${next}`;
  const cjkOrPunct = /[\u3400-\u9fff\uF900-\uFAFF，。！？；：、）】》」』]$/;
  const nextCjk = /^[\u3400-\u9fff\uF900-\uFAFF（【《「『]/.test(next);
  if (cjkOrPunct.test(prev) || nextCjk) return `${prev}${next}`;
  return `${prev} ${next}`;
}

function newFileId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export default function ChatInput({
  onSend,
  disabled,
  placeholder,
  editingContent,
  onCancelEdit,
  extractOptions,
  asrOptions,
  seedContent,
  onSeedConsumed,
  initialDraft,
  onDraftChange,
  initialDraftFiles,
  onDraftFilesChange,
  onPendingChange,
  formPrompt,
  fileInputId,
}: ChatInputProps) {
  const [value, setValue] = useState(editingContent ?? initialDraft ?? '');
  const [files, setFiles] = useState<Attachment[]>(() => editingContent == null ? initialDraftFiles ?? [] : []);
  const [limitNotice, setLimitNotice] = useState('');
  const [scanProgress, setScanProgress] = useState<{ id: string; page: number } | null>(null);
  const extracting = Boolean(scanProgress) || files.some((file) => file.status === 'extracting');
  const [dragOver, setDragOver] = useState(false);
  const [voicePhase, setVoicePhase] = useState<VoicePhase>('idle');
  const [recordSec, setRecordSec] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const batchRef = useRef(0);
  const recordingRequestRef = useRef(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortMapRef = useRef<Map<string, AbortController>>(new Map());
  const dragDepthRef = useRef(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordStartedAtRef = useRef(0);
  const asrAbortRef = useRef<AbortController | null>(null);
  const cancelRecordRef = useRef(false);
  const stopRecordingRef = useRef<(opts?: { cancel?: boolean }) => void>(() => undefined);

  const voiceBusy = voicePhase !== 'idle';
  const pending = voiceBusy || extracting || Boolean(limitNotice) || files.some((file) => !isDraftAttachment(file));
  const draftHandlers = useRef({ onDraftChange, onDraftFilesChange, onPendingChange });
  useLayoutEffect(() => {
    draftHandlers.current = { onDraftChange, onDraftFilesChange, onPendingChange };
  });
  useLayoutEffect(() => {
    if (editingContent == null) draftHandlers.current.onDraftChange?.(value);
  }, [editingContent, value]);
  useLayoutEffect(() => {
    if (editingContent == null) draftHandlers.current.onDraftFilesChange?.(files.filter(isDraftAttachment));
  }, [editingContent, files]);
  useLayoutEffect(() => {
    draftHandlers.current.onPendingChange?.(pending);
  }, [pending]);

  useEffect(() => {
    if (!seedContent) return;
    setValue(seedContent);
    onSeedConsumed?.();
  }, [seedContent, onSeedConsumed]);

  const autoGrow = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    // 先置 auto 再量 scrollHeight，删除文字时也能回缩
    el.style.height = 'auto';
    const available = window.visualViewport?.height ?? window.innerHeight;
    const cap = Math.max(44, Math.min(TEXTAREA_MAX_HEIGHT, Math.floor(available * 0.22)));
    const measured = el.scrollHeight;
    el.style.height = `${Math.min(measured, cap)}px`;
    el.style.overflowY = measured > cap ? 'auto' : 'hidden';
  }, []);

  // 含样例注入 / 编辑回填 / 粘贴：凡 value 变化都同步高度
  useLayoutEffect(() => {
    autoGrow();
  }, [value, autoGrow, extracting, voicePhase, placeholder, formPrompt]);

  useEffect(() => {
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', autoGrow);
    window.addEventListener('resize', autoGrow);
    return () => {
      viewport?.removeEventListener('resize', autoGrow);
      window.removeEventListener('resize', autoGrow);
    };
  }, [autoGrow]);

  const clearRecordTimer = useCallback(() => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  }, []);

  const releaseMediaStream = useCallback(() => {
    const stream = mediaStreamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      mediaStreamRef.current = null;
    }
  }, []);

  const appendTranscript = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setValue((prev) => joinTranscript(prev, trimmed));
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      const end = el.value.length;
      el.setSelectionRange(end, end);
    });
  }, []);

  const transcribeBlob = useCallback(
    async (blob: Blob) => {
      setVoicePhase('transcribing');
      setVoiceError(null);
      asrAbortRef.current?.abort();
      const controller = new AbortController();
      asrAbortRef.current = controller;

      try {
        const { wav, durationSec } = await blobToAsrWav(blob, {
          maxDurationSec: ASR_MAX_DURATION_SEC,
        });
        controller.signal.throwIfAborted();
        if (durationSec < ASR_MIN_DURATION_MS / 1000) {
          throw new Error('录音过短，请再说长一点后重试');
        }
        const form = new FormData();
        form.append('file', wav, 'speech.wav');
        if (asrOptions?.apiKey) form.append('apiKey', asrOptions.apiKey);

        const res = await fetch('/api/asr', {
          method: 'POST',
          body: form,
          signal: controller.signal,
        });
        const data = (await res.json().catch(() => ({}))) as {
          text?: string;
          error?: string;
        };
        controller.signal.throwIfAborted();
        if (!res.ok) {
          throw new Error(data.error || `识别失败 (${res.status})`);
        }
        if (!data.text?.trim()) {
          throw new Error('未识别到有效语音，请靠近麦克风、减少环境噪音后重试');
        }
        appendTranscript(data.text);
        setVoicePhase('idle');
      } catch (err) {
        if (asrAbortRef.current !== controller || controller.signal.aborted) return;
        if (err instanceof Error && err.name === 'AbortError') {
          setVoicePhase('idle');
          return;
        }
        const msg = err instanceof Error ? err.message : '语音识别失败';
        setVoiceError(msg);
        setVoicePhase('idle');
      } finally {
        if (asrAbortRef.current === controller) asrAbortRef.current = null;
      }
    },
    [appendTranscript, asrOptions?.apiKey]
  );

  const stopRecording = useCallback(
    (opts?: { cancel?: boolean }) => {
      clearRecordTimer();
      cancelRecordRef.current = Boolean(opts?.cancel);
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          releaseMediaStream();
          mediaRecorderRef.current = null;
          recordChunksRef.current = [];
          setVoicePhase('idle');
          setRecordSec(0);
        }
      } else {
        releaseMediaStream();
        setVoicePhase((p) => (p === 'recording' ? 'idle' : p));
        setRecordSec(0);
      }
    },
    [clearRecordTimer, releaseMediaStream]
  );

  stopRecordingRef.current = stopRecording;

  const startRecording = useCallback(async () => {
    if (disabled || extracting || voicePhase !== 'idle') return;
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setVoiceError('语音输入需要在 HTTPS 或 localhost 下使用');
      return;
    }
    // Key 可来自设置页，也可由服务端 DEEPSEEK_API_KEY 兜底（与对话/OCR 一致）
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setVoiceError('当前浏览器不支持麦克风录音');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setVoiceError('当前浏览器不支持录音，请换用较新的 Chrome / Edge / Safari');
      return;
    }

    setVoiceError(null);
    setVoicePhase('requesting');
    const request = ++recordingRequestRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          channelCount: 1,
        },
      });
      if (request !== recordingRequestRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      mediaStreamRef.current = stream;
      recordChunksRef.current = [];

      const mime = pickRecorderMime();
      const recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        if (request !== recordingRequestRef.current) return;
        releaseMediaStream();
        mediaRecorderRef.current = null;
        clearRecordTimer();
        const cancelled = cancelRecordRef.current;
        cancelRecordRef.current = false;
        const chunks = recordChunksRef.current;
        recordChunksRef.current = [];
        const elapsedMs = Date.now() - recordStartedAtRef.current;
        setRecordSec(0);
        if (cancelled) {
          setVoicePhase('idle');
          return;
        }
        if (elapsedMs < ASR_MIN_DURATION_MS) {
          setVoicePhase('idle');
          setVoiceError('录音过短，请再说长一点后再点「完成」');
          return;
        }
        if (chunks.length === 0) {
          setVoicePhase('idle');
          setVoiceError('未采集到有效音频，请检查麦克风后重试');
          return;
        }
        const type = chunks[0]?.type || mime || 'audio/webm';
        const blob = new Blob(chunks, { type });
        void transcribeBlob(blob);
      };

      cancelRecordRef.current = false;
      recorder.start(250);
      recordStartedAtRef.current = Date.now();
      setRecordSec(0);
      setVoicePhase('recording');
      clearRecordTimer();
      recordTimerRef.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - recordStartedAtRef.current) / 1000);
        setRecordSec(elapsed);
        if (elapsed >= ASR_MAX_DURATION_SEC) {
          stopRecordingRef.current();
        }
      }, 200);
    } catch (err) {
      if (request !== recordingRequestRef.current) return;
      releaseMediaStream();
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setVoiceError('麦克风权限被拒绝，请在浏览器设置中允许后重试');
      } else if (name === 'NotFoundError') {
        setVoiceError('未检测到麦克风设备');
      } else {
        setVoiceError(err instanceof Error ? err.message : '无法启动录音');
      }
      setVoicePhase('idle');
    }
  }, [
    clearRecordTimer,
    disabled,
    extracting,
    releaseMediaStream,
    transcribeBlob,
    voicePhase,
  ]);

  const toggleVoice = useCallback(() => {
    if (voicePhase === 'requesting') {
      recordingRequestRef.current++;
      setVoicePhase('idle');
      return;
    }
    if (voicePhase === 'recording') {
      stopRecording();
      return;
    }
    if (voicePhase === 'transcribing') {
      asrAbortRef.current?.abort();
      setVoicePhase('idle');
      setVoiceError('已取消识别');
      return;
    }
    void startRecording();
  }, [startRecording, stopRecording, voicePhase]);

  // 生成开始时中止录音/识别，避免状态卡住
  useEffect(() => {
    if (!disabled) return;
    if (voicePhase === 'requesting') {
      recordingRequestRef.current++;
      setVoicePhase('idle');
    }
    if (voicePhase === 'recording') stopRecording({ cancel: true });
    if (voicePhase === 'transcribing') {
      asrAbortRef.current?.abort();
      setVoicePhase('idle');
    }
  }, [disabled, stopRecording, voicePhase]);

  const cancelPendingInput = useCallback(() => {
    recordingRequestRef.current++;
    batchRef.current++;
    for (const controller of abortMapRef.current.values()) controller.abort();
    abortMapRef.current.clear();
  }, []);

  useLayoutEffect(() => {
    return () => {
      cancelPendingInput();
      clearRecordTimer();
      asrAbortRef.current?.abort();
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.ondataavailable = null;
          recorder.onstop = null;
          recorder.stop();
        } catch {
          /* ignore */
        }
      }
      releaseMediaStream();
    };
  }, [cancelPendingInput, clearRecordTimer, releaseMediaStream]);

  const cancelRead = useCallback((id: string) => {
    abortMapRef.current.get(id)?.abort();
    abortMapRef.current.delete(id);
    setScanProgress((current) => current?.id === id ? null : current);
  }, []);

  const removeFile = useCallback((id: string) => {
    cancelRead(id);
    setFiles((prev) => prev.filter((file) => file.id !== id));
  }, [cancelRead]);

  const clearAllFiles = useCallback(() => {
    batchRef.current++;
    for (const controller of abortMapRef.current.values()) controller.abort();
    abortMapRef.current.clear();
    setFiles([]);
    setScanProgress(null);
    setLimitNotice('');
  }, []);

  // 所有排队的文件立即可见、可取消。按顺序读取，避免多张图片同时占用内存。
  const readBatch = useCallback(async (items: PendingAttachment[]) => {
    const batch = ++batchRef.current;
    const queued = items.map((item) => {
      const controller = new AbortController();
      abortMapRef.current.set(item.id, controller);
      return { item, controller };
    });
    for (const { item, controller } of queued) {
      if (batch !== batchRef.current) break;
      if (controller.signal.aborted) continue;
      try {
        const result = await readAttachment(item, controller.signal, extractOptions);
        if (controller.signal.aborted || batch !== batchRef.current) continue;
        setFiles((prev) => prev.map((file) => file.id === item.id ? result : file));
      } catch {
        if (controller.signal.aborted || batch !== batchRef.current) continue;
        const failure: PendingAttachment = {
          ...item, status: 'error', note: '文件读取失败，请重试。', retryable: true,
        };
        setFiles((prev) => prev.map((file) => file.id === item.id ? failure : file));
      } finally {
        if (abortMapRef.current.get(item.id) === controller) abortMapRef.current.delete(item.id);
      }
    }
  }, [extractOptions]);

  const ingestFiles = useCallback(async (list: File[]) => {
    if (!list.length || disabled || extracting || voiceBusy || abortMapRef.current.size) return;
    const room = Math.max(0, MAX_ATTACHMENTS - files.length);
    if (list.length > room) {
      setLimitNotice(`最多添加 ${MAX_ATTACHMENTS} 个附件，最后 ${list.length - room} 个未添加。`);
    }
    const queued = list.slice(0, room).map((file): PendingAttachment => ({
      id: newFileId(), name: file.name, file, status: 'extracting',
    }));
    if (!queued.length) return;
    setFiles((prev) => [...prev, ...queued]);
    await readBatch(queued);
  }, [disabled, extracting, voiceBusy, files.length, readBatch]);

  const retryFile = useCallback((id: string) => {
    const failed = files.find((file) => file.id === id);
    if (failed?.status !== 'error' || !failed.retryable || disabled || extracting || voiceBusy || abortMapRef.current.size) return;
    const queued: PendingAttachment = { id, name: failed.name, file: failed.file, status: 'extracting' };
    setFiles((prev) => prev.map((file) => file.id === id ? queued : file));
    void readBatch([queued]);
  }, [files, disabled, extracting, voiceBusy, readBatch]);

  const handleScan = useCallback(async (id: string) => {
    const attachment = files.find((file) => file.id === id);
    if (!attachment?.scan || disabled || voiceBusy || extracting || abortMapRef.current.size) return;
    const controller = new AbortController();
    abortMapRef.current.set(id, controller);
    setScanProgress({ id, page: 0 });
    try {
      await scanAttachment(attachment, controller.signal, extractOptions, (page, result) => {
        if (controller.signal.aborted) return;
        setScanProgress({ id, page });
        if (result) setFiles((prev) => prev.map((file) => file.id === id ? result : file));
      });
    } catch {
      if (!controller.signal.aborted) {
        setFiles((prev) => prev.map((file) => file.id === id
          ? { ...file, acknowledged: false, note: [file.note, '无法打开 PDF，请重新尝试识读扫描页。'].join('。') }
          : file));
      }
    } finally {
      if (abortMapRef.current.get(id) === controller) {
        abortMapRef.current.delete(id);
        setScanProgress(null);
      }
    }
  }, [files, disabled, voiceBusy, extracting, extractOptions]);

  const prompt = editingContent == null ? formPrompt?.trim() : undefined;
  const formOnly = Boolean(prompt && !value.trim() && !files.length);
  const canSend = !disabled && !voiceBusy && !extracting && !limitNotice && files.every(isUsable) &&
    Boolean(value.trim() || files.length || formOnly);
  const handleSend = useCallback(() => {
    if (!canSend) return;
    const submission = buildSubmission(value, files, prompt);
    if (!submission) return;
    onSend(submission.content, submission.images.length ? { images: submission.images } : undefined);
  }, [canSend, value, files, prompt, onSend]);

  const handleKeyDown = useCallback((event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!isSendKey(event.nativeEvent, window.matchMedia('(max-width: 767px), (pointer: coarse)').matches)) return;
    event.preventDefault();
    handleSend();
  }, [handleSend]);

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
      if (disabled || extracting || voiceBusy || files.length >= MAX_ATTACHMENTS) return;
      if (![...e.dataTransfer.types].includes('Files')) return;
      dragDepthRef.current += 1;
      setDragOver(true);
    },
    [disabled, extracting, voiceBusy, files.length]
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
      if (disabled || extracting || voiceBusy || files.length >= MAX_ATTACHMENTS) {
        e.dataTransfer.dropEffect = 'none';
        return;
      }
      e.dataTransfer.dropEffect = 'copy';
    },
    [disabled, extracting, voiceBusy, files.length]
  );

  const handleDrop = useCallback(
    async (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      dragDepthRef.current = 0;
      setDragOver(false);
      if (disabled || extracting || voiceBusy || files.length >= MAX_ATTACHMENTS) return;
      const list = Array.from(e.dataTransfer.files || []);
      await ingestFiles(list);
    },
    [disabled, extracting, voiceBusy, files.length, ingestFiles]
  );

  const remainingRecordSec = Math.max(0, ASR_MAX_DURATION_SEC - recordSec);

  return (
    <div
      className="relative min-w-0 space-y-1.5"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {editingContent != null && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          <span>正在编辑，发送后将创建新版本，原对话会保留。</span>
          <button type="button" className="min-h-11 shrink-0 underline" onClick={onCancelEdit}>取消编辑</button>
        </div>
      )}
      {dragOver && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl border-2 border-dashed border-blue-400 bg-blue-50/90 dark:border-blue-500 dark:bg-blue-950/80">
          <p className="text-sm font-medium text-blue-700 dark:text-blue-200">
            松开以上传 .txt / PDF / 图片
          </p>
        </div>
      )}
      <AttachmentTray
        files={files}
        busy={disabled || extracting || voiceBusy}
        limitNotice={limitNotice}
        onAcknowledgeLimit={() => setLimitNotice('')}
        onAcknowledgeFile={(id) => setFiles((prev) => prev.map((file) =>
          file.id === id && isDraftAttachment(file) && !isUsable(file) ? { ...file, acknowledged: true } : file
        ))}
        onRetry={retryFile}
        onScan={handleScan}
        onCancelScan={cancelRead}
        scanProgress={scanProgress}
        onRemove={removeFile}
        onClear={clearAllFiles}
      />
      {voicePhase === 'recording' && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/90 px-3 py-2 dark:border-red-900/60 dark:bg-red-950/40">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-70" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-red-700 dark:text-red-300">正在录音…</p>
              <p className="text-[11px] text-red-600/80 dark:text-red-400/80">
                剩余 {remainingRecordSec}s<span className="hidden sm:inline"> · 说完后点「完成」或麦克风</span>
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="tabular-nums text-sm font-semibold text-red-700 dark:text-red-300">
              {formatRecordTimer(recordSec)}
            </span>
            <button
              type="button"
              onClick={() => stopRecording()}
              className="min-h-11 min-w-11 rounded-lg bg-red-600 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-red-700"
            >
              完成
            </button>
            <button
              type="button"
              onClick={() => stopRecording({ cancel: true })}
              className="min-h-11 min-w-11 rounded-lg px-2 py-1 text-xs font-medium text-red-700/80 transition-colors hover:bg-red-100 dark:text-red-300 dark:hover:bg-red-900/40"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {(voicePhase === 'transcribing' || voicePhase === 'requesting') && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/90 px-3 py-2 dark:border-blue-900/50 dark:bg-blue-950/40">
          <div className="flex items-center gap-2.5">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />
            <p className="text-xs font-medium text-blue-700 dark:text-blue-300" role="status">{voicePhase === 'requesting' ? '等待麦克风授权…' : '正在识别语音…'}</p>
          </div>
          <button
            type="button"
            onClick={toggleVoice}
            className="min-h-11 min-w-11 rounded-lg px-2 py-1 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-100 dark:text-blue-300 dark:hover:bg-blue-900/40"
          >
            取消
          </button>
        </div>
      )}

      {voiceError && voicePhase === 'idle' && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-800/60 dark:bg-amber-950/30">
          <p className="text-xs leading-relaxed text-amber-800 dark:text-amber-200">{voiceError}</p>
          <button
            type="button"
            onClick={() => setVoiceError(null)}
            className="min-h-11 min-w-11 shrink-0 rounded-md px-1.5 py-0.5 text-xs text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/40"
            aria-label="关闭提示"
          >
            关闭
          </button>
        </div>
      )}

      <div
        className={`flex min-w-0 items-end gap-0.5 rounded-2xl border bg-white p-1 shadow-sm sm:gap-1 sm:px-2 sm:py-1.5 focus-within:ring-1 dark:bg-slate-800 ${
          voicePhase === 'recording'
            ? 'border-red-300 focus-within:border-red-400 focus-within:ring-red-200 dark:border-red-700'
            : dragOver
              ? 'border-blue-400 focus-within:border-blue-400 focus-within:ring-blue-300 dark:border-blue-500'
              : 'border-slate-200 focus-within:border-slate-400 focus-within:ring-slate-300 dark:border-slate-600 dark:focus-within:border-slate-500'
        }`}
      >
        <input
          ref={fileInputRef}
          id={fileInputId}
          disabled={disabled || extracting || voiceBusy || files.length >= MAX_ATTACHMENTS}
          type="file"
          accept={ACCEPTED_TYPES}
          multiple
          onChange={handleFileChange}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={disabled || extracting || voiceBusy || files.length >= MAX_ATTACHMENTS}
          className="flex size-11 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50 dark:hover:bg-slate-700"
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
          aria-label="输入问题"
          enterKeyHint="enter"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            voicePhase === 'recording'
              ? '正在听写…说完后点麦克风或「完成」'
              : voicePhase === 'transcribing'
                ? '识别中，请稍候…'
                : extracting
                  ? '正在读取附件…'
                  : formOnly ? '可补充问题' : placeholder
          }
          disabled={disabled || voicePhase === 'transcribing'}
          rows={1}
          className="max-h-[168px] min-h-11 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent py-2.5 text-base leading-6 md:pointer-fine:text-sm text-slate-800 outline-none placeholder:text-slate-400 disabled:opacity-50 dark:text-slate-200 dark:placeholder:text-slate-500"
        />

        <button
          type="button"
          onClick={toggleVoice}
          disabled={disabled || extracting}
          className={`relative flex size-11 shrink-0 items-center justify-center rounded-lg transition-colors disabled:opacity-50 ${
            voicePhase === 'recording'
              ? 'bg-red-600 text-white hover:bg-red-700'
              : voicePhase === 'transcribing'
                ? 'bg-blue-100 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300'
                : 'text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-700'
          }`}
          aria-label={
            voicePhase === 'recording'
              ? '结束录音并识别'
              : voicePhase === 'transcribing'
                ? '取消识别'
                : voicePhase === 'requesting' ? '取消麦克风授权请求' : '语音输入'
          }
          title={
            voicePhase === 'recording'
              ? '结束录音并识别'
              : voicePhase === 'transcribing'
                ? '取消识别'
                : voicePhase === 'requesting' ? '取消麦克风授权请求' : `语音输入（最长 ${ASR_MAX_DURATION_SEC} 秒）`
          }
        >
          {voicePhase === 'transcribing' || voicePhase === 'requesting' ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
          ) : voicePhase === 'recording' ? (
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
              <path d="M5.25 4.5A1.75 1.75 0 0 0 3.5 6.25v7.5c0 .966.784 1.75 1.75 1.75h7.5A1.75 1.75 0 0 0 14.5 13.75v-7.5A1.75 1.75 0 0 0 12.75 4.5h-7.5Z" />
            </svg>
          ) : (
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5">
              <path d="M7 4a3 3 0 0 1 6 0v6a3 3 0 1 1-6 0V4Z" />
              <path d="M5.5 9.643a.75.75 0 0 0-1.5 0V10a6 6 0 0 0 5.25 5.954V17.5h-1.5a.75.75 0 0 0 0 1.5h4.5a.75.75 0 0 0 0-1.5h-1.5v-1.546A6 6 0 0 0 16 10v-.357a.75.75 0 0 0-1.5 0V10a4.5 4.5 0 0 1-9 0v-.357Z" />
            </svg>
          )}
        </button>

        <button
          type="button"
          onClick={handleSend}
          disabled={!canSend}
          className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white transition-colors hover:bg-blue-700 disabled:bg-slate-300"
          aria-label={formOnly ? '发送患者资料' : '发送'}
          title={formOnly ? '发送患者资料' : '发送'}
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
            <path d="M3.105 3.105a.75.75 0 0 1 .814-.18l13.5 5.25a.75.75 0 0 1 0 1.394l-13.5 5.25a.75.75 0 0 1-1.012-.884L4.69 10 2.907 5.265a.75.75 0 0 1 .198-.684Z" />
            <path d="M5.25 10.25h8v-.5h-8v.5Z" />
          </svg>
        </button>
      </div>
      <p className="composer-hint px-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        {formOnly ? (
          <span>已填患者资料，可直接发送或补充问题。</span>
        ) : (
          <>
            <span className="md:hidden md:pointer-coarse:inline">回车换行，点箭头发送 · 请先脱敏</span>
            <span className="hidden md:pointer-fine:inline">
              Enter 发送 · Shift+Enter 换行 · TXT ≤2 MB、PDF ≤15 MB、图片 ≤8 MB，最多 {MAX_ATTACHMENTS} 个 · 请先脱敏
            </span>
          </>
        )}
      </p>
    </div>
  );
}
