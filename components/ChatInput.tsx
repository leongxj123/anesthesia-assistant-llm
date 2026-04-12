'use client';

import { useState, useRef, useCallback, useEffect, KeyboardEvent, ChangeEvent } from 'react';

// --- Types ---

interface AttachedFile {
  name: string;
  content: string;
  type: string;
  preview?: string; // base64 data URL for image previews
}

interface ChatInputProps {
  onSend: (content: string, files?: { name: string; content: string; type: string }[]) => void;
  disabled: boolean;
  placeholder: string;
  editingContent?: string | null;
}

// --- Accepted file types ---

const ACCEPTED_TYPES = '.txt,.pdf,.docx,.jpg,.jpeg,.png';
const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png'];
const TEXT_EXTENSIONS = ['txt'];

function getExtension(filename: string): string {
  return filename.split('.').pop()?.toLowerCase() ?? '';
}

// --- Component ---

export default function ChatInput({ onSend, disabled, placeholder, editingContent }: ChatInputProps) {
  const [value, setValue] = useState('');
  const [files, setFiles] = useState<AttachedFile[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // --- Populate textarea when editing a previous message ---
  useEffect(() => {
    if (editingContent != null) {
      setValue(editingContent);
      // Focus and auto-grow after setting value
      setTimeout(() => {
        textareaRef.current?.focus();
        const el = textareaRef.current;
        if (el) {
          el.style.height = 'auto';
          el.style.height = Math.min(el.scrollHeight, 200) + 'px';
        }
      }, 50);
    }
  }, [editingContent]);

  // --- Auto-grow textarea ---
  const autoGrow = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 200) + 'px';
  }, []);

  // --- Build final message ---
  const buildMessage = useCallback((text: string, attached: AttachedFile[]): string => {
    if (attached.length === 0) return text;

    const fileSection = attached
      .map((f) => f.content)
      .join('\n\n');

    const parts = ['[患者资料]', fileSection];
    if (text) {
      parts.push('', '[用户输入]', text);
    }
    return parts.join('\n');
  }, []);

  // --- Send handler ---
  const handleSend = useCallback(() => {
    const trimmed = value.trim();
    if ((!trimmed && files.length === 0) || disabled) return;

    const message = buildMessage(trimmed, files);
    const filePayload = files.length > 0
      ? files.map(({ name, content, type }) => ({ name, content, type }))
      : undefined;

    onSend(message, filePayload);
    setValue('');
    setFiles([]);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  }, [value, files, disabled, onSend, buildMessage]);

  // --- Keyboard handler ---
  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend]
  );

  // --- File selection handler ---
  const handleFileChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files;
    if (!selected) return;

    Array.from(selected).forEach((file) => {
      const ext = getExtension(file.name);

      if (TEXT_EXTENSIONS.includes(ext)) {
        const reader = new FileReader();
        reader.onload = () => {
          setFiles((prev) => [
            ...prev,
            { name: file.name, content: reader.result as string, type: file.type },
          ]);
        };
        reader.readAsText(file);
      } else if (IMAGE_EXTENSIONS.includes(ext)) {
        const reader = new FileReader();
        reader.onload = () => {
          setFiles((prev) => [
            ...prev,
            {
              name: file.name,
              content: `[图片: ${file.name}]`,
              type: file.type,
              preview: reader.result as string,
            },
          ]);
        };
        reader.readAsDataURL(file);
      } else {
        // pdf, docx — just store filename marker
        setFiles((prev) => [
          ...prev,
          { name: file.name, content: `[文件: ${file.name}]`, type: file.type },
        ]);
      }
    });

    // Reset so the same file can be re-selected
    e.target.value = '';
  }, []);

  // --- Remove a file chip ---
  const removeFile = useCallback((index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const canSend = !disabled && (value.trim().length > 0 || files.length > 0);

  // --- Render ---
  return (
    <div className="space-y-2">
      {/* File chips */}
      {files.length > 0 && (
        <div className="flex flex-wrap gap-2 px-1">
          {files.map((f, i) => (
            <div
              key={`${f.name}-${i}`}
              className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 py-1 pl-2 pr-1 text-xs text-slate-600"
            >
              {f.preview ? (
                <img
                  src={f.preview}
                  alt={f.name}
                  className="h-5 w-5 rounded object-cover"
                />
              ) : (
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 16 16"
                  fill="currentColor"
                  className="h-3.5 w-3.5 text-slate-400"
                >
                  <path d="M3.5 2A1.5 1.5 0 0 0 2 3.5v9A1.5 1.5 0 0 0 3.5 14h9a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 12.5 5H7.621a1.5 1.5 0 0 1-1.06-.44L5.44 3.44A1.5 1.5 0 0 0 4.38 3H3.5Z" />
                </svg>
              )}
              <span className="max-w-[120px] truncate">{f.name}</span>
              <button
                type="button"
                onClick={() => removeFile(i)}
                className="flex h-4 w-4 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-600"
                aria-label={`移除 ${f.name}`}
              >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="h-3 w-3">
                  <path d="M5.28 4.22a.75.75 0 0 0-1.06 1.06L6.94 8l-2.72 2.72a.75.75 0 1 0 1.06 1.06L8 9.06l2.72 2.72a.75.75 0 1 0 1.06-1.06L9.06 8l2.72-2.72a.75.75 0 0 0-1.06-1.06L8 6.94 5.28 4.22Z" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Input row */}
      <div className="flex items-end gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm focus-within:border-slate-400 focus-within:ring-1 focus-within:ring-slate-300 dark:border-slate-600 dark:bg-slate-800 dark:focus-within:border-slate-500">
        {/* Hidden file input */}
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_TYPES}
          multiple
          onChange={handleFileChange}
          className="hidden"
        />

        {/* Attachment button */}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={disabled}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50 disabled:cursor-not-allowed"
          aria-label="添加附件"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5">
            <path
              fillRule="evenodd"
              d="M15.621 4.379a3.5 3.5 0 0 0-4.95 0l-6.5 6.5a2.25 2.25 0 1 0 3.182 3.182l5.25-5.25a.75.75 0 0 1 1.06 1.06l-5.25 5.25a3.75 3.75 0 1 1-5.303-5.303l6.5-6.5a5 5 0 0 1 7.071 7.071l-6.5 6.5a3.25 3.25 0 0 1-4.596-4.596l5.25-5.25a.75.75 0 0 1 1.06 1.06l-5.25 5.25a1.75 1.75 0 0 0 2.475 2.475l6.5-6.5a3.5 3.5 0 0 0 0-4.95Z"
              clipRule="evenodd"
            />
          </svg>
        </button>

        {/* Textarea */}
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            autoGrow();
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          disabled={disabled}
          rows={1}
          className="max-h-[200px] flex-1 resize-none bg-transparent py-1 text-sm text-slate-800 outline-none placeholder:text-slate-400 disabled:opacity-50 dark:text-slate-200 dark:placeholder:text-slate-500"
        />

        {/* Send button */}
        <button
          type="button"
          onClick={handleSend}
          disabled={!canSend}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white transition-colors hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed"
          aria-label="发送"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="h-4 w-4"
          >
            <path d="M3.105 3.105a.75.75 0 0 1 .814-.18l13.5 5.25a.75.75 0 0 1 0 1.394l-13.5 5.25a.75.75 0 0 1-1.012-.884L4.69 10 2.907 5.265a.75.75 0 0 1 .198-.684Z" />
            <path d="M5.25 10.25h8v-.5h-8v.5Z" />
          </svg>
        </button>
      </div>
    </div>
  );
}
