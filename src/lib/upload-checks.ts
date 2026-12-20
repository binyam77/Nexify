import { ApiError } from "./api-client";
import { uploadFileRequest } from "../api/upload.api";
import type { UploadPurpose } from "../api/upload.api";
import { getStoredToken } from "./token-store";

// ገደቦች ከ server (uploads.service.ts) ጋር ይመሳሰላሉ። Server ብቻ ነው ወሳኙ፤
// እዚህ ያሉት ከንቱ ሰቀላ እንዳይሄድ ለተጠቃሚ ፈጣን መልስ ለመስጠት ነው።
const MB = 1024 * 1024;
const MAX_IMAGE_BYTES = 5 * MB;
const MAX_VIDEO_BYTES = 25 * MB;

export function checkFileBeforeUpload(
  file: File,
  purpose: UploadPurpose,
): string | null {
  const isImage = file.type.startsWith("image/");
  const isVideo = file.type.startsWith("video/");
  if (purpose === "avatar" && !isImage)
    return "Profile photo must be an image.";
  if (!isImage && !isVideo) return "Choose a photo or a video.";
  if (isImage && file.size > MAX_IMAGE_BYTES)
    return "Photos can be up to 5 MB.";
  if (isVideo && file.size > MAX_VIDEO_BYTES)
    return "Videos can be up to 25 MB.";
  return null;
}

export function uploadErrorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.statusCode === 413) return "This file is too large.";
    if (e.statusCode === 429)
      return "Too many uploads. Wait a minute and try again.";
    if (e.statusCode === 400) return e.message;
  }
  if (e instanceof Error && e.message) return e.message;
  return "Upload failed. Check your connection and try again.";
}
// የአቫታር ምስል ይፈትሻል፣ ይሰቅላል፣ እና ዘመድ url ይመልሳል (ወደ updateProfile የሚላከው ይህ ብቻ)
export async function uploadAvatarImage(file: File): Promise<string> {
  const problem = checkFileBeforeUpload(file, "avatar");
  if (problem) throw new Error(problem);
  const result = await uploadFileRequest(
    getStoredToken() ?? "",
    file,
    "avatar",
    file.name,
  );
  if (result.mediaType !== "IMAGE") {
    throw new Error("Profile photo must be an image.");
  }
  return result.url;
}
