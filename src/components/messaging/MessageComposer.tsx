import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { FileText, Paperclip, Pencil, Send, Smile, X } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { uploadFileRequest } from "../../api/upload.api";
import { compressImage } from "../../lib/image-compress";

export type ComposerMediaType = "image" | "video" | "audio" | "pdf";

interface MessageComposerProps {
  placeholder?: string;
  /** ለ edit ሁኔታ — የሚስተካከለው ጽሑፍ (ወላጁ `key` በመቀየር እንደገና ይፈጥረዋል) */
  initialText?: string;
  editing?: boolean;
  onSend: (
    text: string,
    mediaUrl?: string,
    mediaType?: ComposerMediaType,
  ) => void;
  onSubmitEdit?: (text: string) => void;
  onCancelEdit?: () => void;
  onTyping?: () => void;
  /** ሲፈጠር ትኩረት ይሰጣል (edit ወይም "Say Hi" ጽሑፍ ሲገባ) */
  autoFocus?: boolean;
}
// ከ backend ገደቦች (uploads.service.ts) ጋር ይመሳሰል — ፎቶ በራሱ ይጨመቃል
const MB = 1024 * 1024;
const MAX_FILE_BYTES = {
  video: 25 * MB,
  audio: 10 * MB,
  pdf: 10 * MB,
} as const;

const EMOJIS = [
  "😀",
  "😃",
  "😄",
  "😁",
  "😆",
  "😅",
  "😂",
  "🤣",
  "🙂",
  "😉",
  "😊",
  "😍",
  "🥰",
  "😘",
  "😋",
  "😎",
  "🤔",
  "😐",
  "😴",
  "😢",
  "😭",
  "😡",
  "😱",
  "🙏",
  "👍",
  "👎",
  "👏",
  "🙌",
  "💪",
  "🤝",
  "❤️",
  "🔥",
  "🎉",
  "✨",
  "💯",
  "✅",
  "❌",
  "👀",
  "🎁",
  "🌹",
];

interface Attached {
  url: string;
  type: ComposerMediaType;
  name: string;
}

// የተጋራ የመጻፊያ (Channel / Group / Chat): ጽሑፍ፣ emoji፣ መያያዝ፣ edit
export default function MessageComposer({
  placeholder = "Message",
  initialText = "",
  editing = false,
  onSend,
  onSubmitEdit,
  onCancelEdit,
  onTyping,
  autoFocus = false,
}: MessageComposerProps) {
  const [text, setText] = useState(initialText);
  const [attached, setAttached] = useState<Attached | null>(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const { accessToken } = useAuth();

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const canSend =
    !isUploading && (text.trim().length > 0 || (!editing && attached !== null));

  // ጽሑፉ ሲያድግ ሳጥኑ ያድጋል (እስከ ~7 መስመር)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const maxHeight = 160;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? "auto" : "hidden";
  }, [text]);

  // ሲፈጠር ትኩረት ይሰጣል — ጠቋሚው ከጽሑፉ መጨረሻ
  useEffect(() => {
    const el = textareaRef.current;
    if (!autoFocus || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [autoFocus]);

  // ክፍሉ ሲዘጋ ሰዓት ቆጣሪው ይቆማል
  useEffect(() => {
    return () => {
      if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    };
  }, []);

  const showError = (message: string) => {
    setErrorText(message);
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    errorTimerRef.current = setTimeout(() => setErrorText(null), 4000);
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // ተመሳሳይ ፋይል እንደገና ቢመረጥ እንዲሰራ
    if (!file || isUploading) return;
    if (!accessToken) {
      showError("Please sign in again to attach files.");
      return;
    }

    setIsUploading(true);
    try {
      let body: Blob = file;
      if (file.type.startsWith("image/")) {
        if (file.type === "image/svg+xml") {
          throw new Error("SVG images are not supported.");
        }
        body = await compressImage(file); // ወደ JPEG ይጨመቃል
      } else {
        const kind = file.type.startsWith("video/")
          ? "video"
          : file.type.startsWith("audio/")
            ? "audio"
            : file.type === "application/pdf"
              ? "pdf"
              : null;
        if (!kind) throw new Error("Unsupported file type.");
        if (file.size > MAX_FILE_BYTES[kind]) {
          throw new Error(
            `File is too large (max ${MAX_FILE_BYTES[kind] / MB} MB for this type).`,
          );
        }
      }
      // የፋይሉን እውነተኛ ዓይነት server ራሱ ይወስናል
      const result = await uploadFileRequest(
        accessToken,
        body,
        "media",
        file.name,
      );
      setAttached({
        url: result.url,
        type: result.mediaType.toLowerCase() as ComposerMediaType,
        name: file.name,
      });
    } catch (err) {
      showError(
        err instanceof Error ? err.message : "Could not attach this file.",
      );
    } finally {
      setIsUploading(false);
    }
  };

  const submit = () => {
    if (!canSend) return;
    const trimmed = text.trim();
    if (editing) {
      onSubmitEdit?.(trimmed);
      return;
    }
    onSend(trimmed, attached?.url, attached?.type);
    setText("");
    setAttached(null);
    setShowEmoji(false);
  };

  return (
    <div className="relative shrink-0 bg-surface border-t border-border px-3 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
      {errorText && (
        <p
          role="alert"
          className="mb-2 rounded-xl border border-error-border bg-error-light px-3 py-2 text-xs font-medium text-error"
        >
          {errorText}
        </p>
      )}

      {editing && (
        <div className="mb-2 flex items-center justify-between rounded-xl border border-primary-border bg-primary-light px-3 py-2">
          <span className="flex items-center gap-2 text-xs font-semibold text-primary">
            <Pencil className="w-4 h-4" />
            Editing message
          </span>
          <button
            type="button"
            onClick={onCancelEdit}
            aria-label="Cancel edit"
            className="p-1 rounded-full text-primary hover:bg-surface-hover"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {isUploading && (
        <div className="mb-2 flex items-center gap-2 rounded-xl border border-border bg-surface-secondary px-3 py-2 text-sm text-text-secondary">
          <span className="h-2 w-2 animate-pulse rounded-full bg-primary" />
          Uploading…
        </div>
      )}

      {attached && !editing && (
        <div className="mb-2 flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-secondary px-3 py-2">
          <span className="flex min-w-0 items-center gap-2 text-sm text-text-secondary">
            <FileText className="w-4 h-4 shrink-0 text-icon-secondary" />
            <span className="truncate">{attached.name}</span>
          </span>
          <button
            type="button"
            onClick={() => setAttached(null)}
            aria-label="Remove attachment"
            className="p-1 rounded-full text-icon-secondary hover:bg-surface-hover"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {showEmoji && (
        <div className="absolute bottom-full left-3 z-20 mb-2 grid w-72 grid-cols-8 gap-1 rounded-2xl border border-border bg-white p-2 shadow-xl">
          {EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => setText((prev) => prev + emoji)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-xl hover:bg-surface-hover active:scale-90"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex items-end gap-2"
      >
        {!editing && (
          <button
            type="button"
            onClick={() => {
              fileInputRef.current?.click();
              setShowEmoji(false);
            }}
            aria-label="Attach file"
            disabled={isUploading}
            className="mb-1 shrink-0 rounded-full p-2.5 text-icon-secondary transition-colors hover:bg-surface-hover hover:text-icon-active"
          >
            <Paperclip className="w-6 h-6" />
          </button>
        )}

        <div className="flex flex-1 items-end gap-1 rounded-3xl border border-input-special-border bg-input-special-bg px-3 py-1.5 transition-colors focus-within:border-input-special-focus">
          <textarea
            ref={textareaRef}
            value={text}
            rows={1}
            onChange={(e) => {
              setText(e.target.value);
              onTyping?.();
            }}
            placeholder={placeholder}
            className="min-h-[24px] flex-1 resize-none bg-transparent py-1.5 text-base md:text-sm text-input-special-text outline-none placeholder:text-input-special-placeholder"
          />
          <button
            type="button"
            onClick={() => setShowEmoji((v) => !v)}
            aria-label="Emoji"
            aria-expanded={showEmoji}
            className="mb-0.5 shrink-0 rounded-full p-1.5 text-icon-secondary transition-colors hover:text-icon-active"
          >
            <Smile className="w-6 h-6" />
          </button>
        </div>

        <button
          type="submit"
          disabled={!canSend}
          aria-label={editing ? "Save edit" : "Send message"}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary text-text-on-primary transition-colors hover:bg-primary-hover disabled:opacity-40"
        >
          <Send className="w-5 h-5 -rotate-12 translate-x-0.5" />
        </button>
      </form>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*,audio/*,application/pdf"
        onChange={(e) => void handleFileChange(e)}
        className="hidden"
      />
    </div>
  );
}
