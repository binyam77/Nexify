import { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { X, Upload } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { getStoredToken } from "../lib/token-store";
import { uploadFileRequest } from "../api/upload.api";
import { createPost } from "../api/posts.api";
import {
  checkFileBeforeUpload,
  uploadErrorMessage,
} from "../lib/upload-checks";

// #word (ፊደል፣ ቁጥር፣ _)፤ ከ backend ደንብ (CreatePostDto) ጋር ይመሳሰላል፣ አማርኛም ይደግፋል
function extractHashtags(text: string): string[] {
  const found = text.match(/#[\p{L}\p{N}_]{1,50}/gu) ?? [];
  return [...new Set(found)].slice(0, 30);
}

interface UploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialFile?: File | null;
}

export default function UploadModal({
  isOpen,
  onClose,
  initialFile,
}: UploadModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [caption, setCaption] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [isVideo, setIsVideo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const { user, updateUser } = useAuth();
  // ፋይሉ ተሰቅሎ createPost ከወደቀ እንደገና እንዳይሰቀል
  const uploadedRef = useRef<{
    file: File;
    url: string;
    type: "IMAGE" | "VIDEO";
  } | null>(null);

  // የ preview blob URL ሲቀየር ወይም ሲዘጋ ማስለቀቅ (memory leak)
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- external prop (parent-picked file) ን ወደ local UI state ማስገባት ትክክለኛ pattern ነው
    if (initialFile) {
      const problem = checkFileBeforeUpload(initialFile, "media");
      if (problem) {
        setError(problem);
        return;
      }
      setIsVideo(initialFile.type.startsWith("video/"));
      setSelectedFile(initialFile);
      setPreviewUrl(URL.createObjectURL(initialFile));
    }
  }, [initialFile]);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // ተመሳሳይ ፋይል እንደገና መምረጥ እንዲቻል
    if (!file) return;
    const problem = checkFileBeforeUpload(file, "media");
    if (problem) {
      setError(problem);
      return;
    }
    uploadedRef.current = null;
    setError(null);
    setIsVideo(file.type.startsWith("video/"));
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleClose = () => {
    uploadedRef.current = null;
    setSelectedFile(null);
    setPreviewUrl("");
    setCaption("");
    setError(null);
    onClose();
  };

  const handleSubmit = async () => {
    if (!selectedFile || isUploading) return;
    setIsUploading(true);
    setError(null);
    try {
      // ቀድሞ ተሰቅሎ ከሆነ (createPost ብቻ ወድቆ ነበር) እንደገና አይሰቀልም
      let uploaded = uploadedRef.current;
      if (!uploaded || uploaded.file !== selectedFile) {
        const result = await uploadFileRequest(
          getStoredToken() ?? "",
          selectedFile,
          "media",
          selectedFile.name,
        );
        if (result.mediaType !== "IMAGE" && result.mediaType !== "VIDEO") {
          throw new Error("Choose a photo or a video.");
        }
        uploaded = {
          file: selectedFile,
          url: result.url,
          type: result.mediaType,
        };
        uploadedRef.current = uploaded;
      }

      await createPost({
        caption: caption.trim() || undefined,
        hashtags: extractHashtags(caption),
        media: [{ url: uploaded.url, type: uploaded.type }],
      });

      updateUser({ postsCount: (user?.postsCount ?? 0) + 1 });
      handleClose();
      navigate("/profile", { state: { refreshPosts: Date.now() } });
    } catch (e) {
      console.error("Post failed:", e);
      setError(uploadErrorMessage(e));
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-bg flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
        <button
          onClick={handleClose}
          className="p-1 rounded-full hover:bg-surface-hover"
        >
          <X className="w-5 h-5 text-icon-secondary" />
        </button>
        <h3 className="text-base font-bold text-text-primary">New Post</h3>
        <div className="w-7" /> {/* symmetry spacer */}
      </div>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
        <input
          ref={fileInputRef}
          type="file"
          accept="video/*,image/*"
          onChange={handleFileChange}
          className="hidden"
        />

        {!selectedFile ? (
          <button
            onClick={() => fileInputRef.current?.click()}
            className="h-64 border-2 border-dashed border-border-strong rounded-xl flex flex-col items-center justify-center gap-3 text-text-muted hover:border-primary-border hover:text-primary transition-colors"
          >
            <Upload className="w-10 h-10" />
            <span className="text-sm font-medium">Choose Video or Photo</span>
          </button>
        ) : (
          <div className="relative h-64 sm:h-80 rounded-xl overflow-hidden bg-black">
            {isVideo ? (
              <video
                src={previewUrl}
                className="h-full w-full object-contain"
                controls
                muted
              />
            ) : (
              <img
                src={previewUrl}
                alt="preview"
                className="h-full w-full object-contain"
              />
            )}
            <button
              onClick={() => {
                uploadedRef.current = null;
                setSelectedFile(null);
                setPreviewUrl("");
              }}
              className="absolute top-2 right-2 bg-black/50 rounded-full p-1"
            >
              <X className="w-4 h-4 text-white" />
            </button>
          </div>
        )}

        <textarea
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="Write a caption... #hashtags"
          rows={4}
          maxLength={2200}
          className="w-full bg-input-bg px-3 py-2 border border-input-border rounded-lg text-sm text-input-text placeholder-input-placeholder resize-none focus:outline-none focus:ring-1 focus:ring-input-focus/20 focus:border-input-focus"
        />

        {error && (
          <p className="text-xs font-semibold text-warning bg-warning-light border border-warning-border rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <button
          onClick={handleSubmit}
          disabled={!selectedFile || isUploading}
          className="w-full py-3 bg-primary text-text-on-primary font-bold rounded-xl disabled:opacity-50 hover:bg-primary-hover transition-colors"
        >
          {isUploading ? "Posting..." : "Post"}
        </button>
      </div>
    </div>
  );
}
