import {
  completeUpload,
  createUpload,
  deleteMediaAsset,
  getPartUrls,
} from "../api/media.api";
import type {
  CompletedPart,
  MediaAssetSummary,
  MediaPurpose,
} from "../api/media.api";

// ገደቦች ከ server (media-assets.service.ts) ጋር ይመሳሰላሉ። Server ብቻ ነው ወሳኙ፤
// እዚህ ያሉት ከንቱ ሰቀላ እንዳይሄድ ፈጣን መልስ ለመስጠት ነው።
const MB = 1024 * 1024;
const MAX_BYTES = {
  image: 10 * MB,
  video: 100 * MB,
  audio: 20 * MB,
  pdf: 20 * MB,
};
const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "audio/mpeg",
  "audio/mp4",
  "audio/ogg",
  "audio/wav",
  "application/pdf",
]);
const PURPOSE_PREFIXES: Record<MediaPurpose, string[]> = {
  POST_MEDIA: ["image/", "video/"],
  AVATAR: ["image/"],
  DOCUMENT: ["application/pdf"],
};

const PART_CONCURRENCY = 3;
const PART_ATTEMPTS = 3;
const PART_TIMEOUT_MS = 3 * 60 * 1000;

export class MediaUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaUploadError";
  }
}

class HttpStatusError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

export function isAbortError(e: unknown): boolean {
  return e instanceof DOMException && e.name === "AbortError";
}

export function checkMediaFile(
  file: File,
  purpose: MediaPurpose,
): string | null {
  const type = file.type.toLowerCase();
  if (!ALLOWED_TYPES.has(type)) return "This file type isn't supported.";
  if (!PURPOSE_PREFIXES[purpose].some((p) => type.startsWith(p))) {
    return purpose === "AVATAR"
      ? "Profile photo must be an image."
      : "This file type isn't allowed here.";
  }
  const limit = type.startsWith("image/")
    ? MAX_BYTES.image
    : type.startsWith("video/")
      ? MAX_BYTES.video
      : type.startsWith("audio/")
        ? MAX_BYTES.audio
        : MAX_BYTES.pdf;
  if (file.size > limit) {
    return `This file is too large (max ${Math.round(limit / MB)} MB).`;
  }
  return null;
}

// ወደ R2 የሚሄደው ጥያቄ የእኛን JWT አይይዝም (presigned URL ራሱ በቂ ነው፣ withCredentials የለም)
function putBlob(
  url: string,
  body: Blob,
  headers: Record<string, string>,
  onProgress: (loaded: number) => void,
  signal?: AbortSignal,
): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.timeout = PART_TIMEOUT_MS;
    for (const [name, value] of Object.entries(headers)) {
      xhr.setRequestHeader(name, value);
    }
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(xhr.getResponseHeader("ETag"));
      } else {
        reject(new HttpStatusError(xhr.status));
      }
    };
    xhr.onerror = () => reject(new Error("Network error"));
    xhr.ontimeout = () => reject(new Error("Upload timed out"));
    xhr.onabort = () => reject(new DOMException("Aborted", "AbortError"));

    if (signal) {
      if (signal.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      signal.addEventListener("abort", () => xhr.abort(), { once: true });
    }
    xhr.send(body);
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface UploadOptions {
  onProgress?: (fraction: number) => void; // 0..1
  signal?: AbortSignal;
}

// ፋይሉን ወደ R2 በቀጥታ ይሰቅላል (server ባይት አያይም)፣ ከዚያ ያረጋግጣል (complete)።
// ዓይነቱ እና መጠኑ ቀድሞ በ checkMediaFile መፈተሽ አለበት።
export async function uploadMedia(
  file: File,
  purpose: MediaPurpose,
  options: UploadOptions = {},
): Promise<MediaAssetSummary> {
  const { onProgress, signal } = options;
  if (!file.type) throw new MediaUploadError("Unknown file type.");

  const intent = await createUpload({
    purpose,
    contentType: file.type,
    size: file.size,
  });

  try {
    let parts: CompletedPart[] | undefined;

    if (intent.mode === "single") {
      if (!intent.uploadUrl) throw new MediaUploadError("Missing upload URL.");
      await putBlob(
        intent.uploadUrl,
        file,
        intent.headers ?? {},
        (loaded) => onProgress?.(Math.min(1, loaded / file.size)),
        signal,
      );
    } else {
      parts = await uploadParts(
        file,
        intent.assetId,
        intent.partSize,
        intent.partCount,
        onProgress,
        signal,
      );
    }

    return await completeUpload(intent.assetId, parts);
  } catch (e) {
    // ያልተጠናቀቀ ሰቀላ ወላጅ-አልባ እንዳይሆን (server ከ 24 ሰዓት በኋላም ያጸዳል)
    await deleteMediaAsset(intent.assetId).catch(() => undefined);
    throw e;
  }
}

async function uploadParts(
  file: File,
  assetId: string,
  partSize: number | undefined,
  partCount: number | undefined,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<CompletedPart[]> {
  if (!partSize || !partCount) {
    throw new MediaUploadError("Invalid multipart upload.");
  }

  // የ URL ዕድሜ አጭር ስለሆነ ሁሉንም አስቀድመን (በ 10 ቡድን) እንጠይቃለን፣ 403 ሲሆን አንዱን እንደገና
  const urls = new Map<number, string>();
  const fetchUrls = async (numbers: number[]) => {
    for (let i = 0; i < numbers.length; i += 10) {
      const res = await getPartUrls(assetId, numbers.slice(i, i + 10));
      for (const p of res.parts) urls.set(p.partNumber, p.url);
    }
  };
  await fetchUrls(Array.from({ length: partCount }, (_, i) => i + 1));

  const loaded = new Map<number, number>();
  const report = () => {
    let sum = 0;
    for (const v of loaded.values()) sum += v;
    onProgress?.(Math.min(1, sum / file.size));
  };

  const results: CompletedPart[] = [];
  const queue = Array.from({ length: partCount }, (_, i) => i + 1);

  const uploadOne = async (n: number) => {
    const blob = file.slice(
      (n - 1) * partSize,
      Math.min(n * partSize, file.size),
    );
    for (let attempt = 1; ; attempt++) {
      try {
        const url = urls.get(n);
        if (!url) throw new MediaUploadError("Missing part URL.");
        loaded.set(n, 0);
        const etag = await putBlob(
          url,
          blob,
          {},
          (b) => {
            loaded.set(n, b);
            report();
          },
          signal,
        );
        if (!etag) {
          throw new MediaUploadError(
            "ETag header is not exposed (check the R2 CORS ExposeHeaders).",
          );
        }
        loaded.set(n, blob.size);
        report();
        results.push({ partNumber: n, etag });
        return;
      } catch (e) {
        if (isAbortError(e) || e instanceof MediaUploadError) throw e;
        if (attempt >= PART_ATTEMPTS) throw e;
        if (e instanceof HttpStatusError && e.status === 403) {
          await fetchUrls([n]); // URL አልቋል
        }
        await sleep(500 * 2 ** (attempt - 1));
      }
    }
  };

  const worker = async () => {
    for (let n = queue.shift(); n !== undefined; n = queue.shift()) {
      await uploadOne(n);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(PART_CONCURRENCY, partCount) }, worker),
  );
  return results;
}
