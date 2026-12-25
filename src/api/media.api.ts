import { apiClient } from "../lib/api-client";

export type MediaPurpose = "POST_MEDIA" | "AVATAR" | "DOCUMENT";
export type MediaKind = "IMAGE" | "VIDEO" | "AUDIO" | "PDF";
export type MediaStatus =
  | "PENDING_UPLOAD"
  | "VALIDATING"
  | "UPLOADED"
  | "PROCESSING"
  | "READY"
  | "FAILED"
  | "DELETED";

export interface UploadIntent {
  assetId: string;
  mode: "single" | "multipart";
  uploadUrl?: string;
  headers?: Record<string, string>;
  partSize?: number;
  partCount?: number;
  expiresAt: string;
}

export interface MediaAssetSummary {
  id: string;
  status: MediaStatus;
  kind: MediaKind;
  purpose: MediaPurpose;
  size: number | null;
  createdAt: string;
}

export interface CompletedPart {
  partNumber: number;
  etag: string;
}

export function createUpload(input: {
  purpose: MediaPurpose;
  contentType: string;
  size: number;
}): Promise<UploadIntent> {
  return apiClient<UploadIntent>("/media/uploads", {
    method: "POST",
    body: input,
  });
}

export function getPartUrls(
  assetId: string,
  partNumbers: number[],
): Promise<{ parts: { partNumber: number; url: string }[] }> {
  return apiClient(`/media/uploads/${assetId}/parts`, {
    method: "POST",
    body: { partNumbers },
  });
}

export function completeUpload(
  assetId: string,
  parts?: CompletedPart[],
): Promise<MediaAssetSummary> {
  return apiClient<MediaAssetSummary>(`/media/uploads/${assetId}/complete`, {
    method: "POST",
    body: parts ? { parts } : {},
  });
}

export function getMediaAsset(assetId: string): Promise<MediaAssetSummary> {
  return apiClient<MediaAssetSummary>(`/media/${assetId}`);
}

export function deleteMediaAsset(assetId: string): Promise<null> {
  return apiClient<null>(`/media/${assetId}`, { method: "DELETE" });
}
