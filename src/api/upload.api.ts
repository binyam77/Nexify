import { ApiError } from "../lib/api-client";
import { refreshAccessToken } from "../lib/refresh-coordinator";

const API_URL = import.meta.env.VITE_API_URL as string;
// ቪዲዮ በደካማ ኔትወርክ ረዥም ጊዜ ሊወስድ ይችላል
const UPLOAD_TIMEOUT_MS = 120_000;

export type UploadPurpose = "media" | "avatar";

export interface UploadResult {
  url: string; // በ DB የሚቀመጥ URL (local: "/files/…"፣ S3: https://…)
  mediaType: "IMAGE" | "VIDEO" | "AUDIO" | "PDF";
  size: number;
}

async function post(
  token: string,
  body: FormData,
  purpose: UploadPurpose,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
  try {
    // Content-Type አናስቀምጥም — browser ራሱ multipart boundary ይጨምራል
    return await fetch(`${API_URL}/uploads?purpose=${purpose}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      credentials: "include",
      body,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function uploadFileRequest(
  accessToken: string,
  file: Blob,
  purpose: UploadPurpose,
  filename: string,
): Promise<UploadResult> {
  const form = new FormData();
  form.append("file", file, filename);

  let response: Response;
  try {
    response = await post(accessToken, form, purpose);
    if (response.status === 401) {
      const fresh = await refreshAccessToken();
      response = await post(fresh, form, purpose);
    }
  } catch {
    throw new Error("Couldn't upload. Check your connection and try again.");
  }

  const data = (await response.json().catch(() => null)) as
    | (Partial<UploadResult> & {
        error?: { message?: string; code?: string };
      })
    | null;

  if (!response.ok) {
    throw new ApiError(
      response.status,
      data?.error?.message ?? "Upload failed.",
      data?.error?.code,
    );
  }
  if (!data?.url || !data.mediaType) throw new Error("Upload failed.");
  return data as UploadResult;
}
