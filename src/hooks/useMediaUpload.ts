import { useCallback, useEffect, useRef, useState } from "react";
import type { MediaAssetSummary, MediaPurpose } from "../api/media.api";
import { shrinkImage } from "../lib/image-resize";
import { checkMediaFile, isAbortError, uploadMedia } from "../lib/media-upload";
import { uploadErrorMessage } from "../lib/upload-checks";

export type UploadPhase = "idle" | "uploading" | "done" | "error";

interface UploadState {
  phase: UploadPhase;
  progress: number; // 0..1
  error: string | null;
  asset: MediaAssetSummary | null;
}

const IDLE: UploadState = {
  phase: "idle",
  progress: 0,
  error: null,
  asset: null,
};

// ፋይል ሲመረጥ start(file) ይጠራል፤ ሰቀላው ተጠቃሚው caption ሲጽፍ ከጀርባ ይሄዳል
export function useMediaUpload(purpose: MediaPurpose) {
  const [state, setState] = useState<UploadState>(IDLE);
  const abortRef = useRef<AbortController | null>(null);
  const runRef = useRef(0); // የተተካ ሩጫ ውጤት ችላ ለማለት

  const start = useCallback(
    async (file: File): Promise<MediaAssetSummary | null> => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const runId = ++runRef.current;
      const isCurrent = () => runRef.current === runId;

      setState({ ...IDLE, phase: "uploading" });
      try {
        const prepared = file.type.startsWith("image/")
          ? await shrinkImage(file)
          : file;
        const problem = checkMediaFile(prepared, purpose);
        if (problem) throw new Error(problem);

        const asset = await uploadMedia(prepared, purpose, {
          signal: controller.signal,
          onProgress: (p) => {
            if (isCurrent()) setState((s) => ({ ...s, progress: p }));
          },
        });
        if (!isCurrent()) return null;
        setState({ phase: "done", progress: 1, error: null, asset });
        return asset;
      } catch (e) {
        if (!isCurrent()) return null;
        if (isAbortError(e)) {
          setState(IDLE);
          return null;
        }
        console.error("Media upload failed:", e);
        setState({
          phase: "error",
          progress: 0,
          error: uploadErrorMessage(e),
          asset: null,
        });
        return null;
      }
    },
    [purpose],
  );

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    runRef.current++;
    setState(IDLE);
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  return { ...state, start, cancel };
}
