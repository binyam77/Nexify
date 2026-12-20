// ⭐ ይህ ፋይል "Backend ጋር እንዴት እንገናኝ" የሚለውን 1 ቦታ ብቻ ይይዛል።
import { getStoredToken } from "./token-store";
import { refreshAccessToken, RefreshError } from "./refresh-coordinator";
import { notifySessionExpired } from "./session-events";

const API_URL = import.meta.env.VITE_API_URL as string;
if (!API_URL) {
  throw new Error("VITE_API_URL is not defined in .env");
}

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code?: string;
  constructor(statusCode: number, message: string, code?: string) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  // ለትልቅ ሰቀላ (ቪዲዮ) ብቻ፤ ነባሪው 15 ሰከንድ ነው
  timeoutMs?: number;
}

// ደካማ network ላይ request ለዘላለም እንዳይንጠለጠል
const REQUEST_TIMEOUT_MS = 15_000;

async function performFetch(
  path: string,
  options: RequestOptions,
  authHeader?: string,
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? REQUEST_TIMEOUT_MS,
  );
  const isFormData = options.body instanceof FormData;
  try {
    const response = await fetch(`${API_URL}${path}`, {
      method: options.method ?? "GET",
      headers: {
        // FormData ሲሆን browser ራሱ boundary ያለበትን Content-Type ያስቀምጣል
        ...(isFormData ? {} : { "Content-Type": "application/json" }),
        ...(authHeader ? { Authorization: authHeader } : {}),
        ...options.headers,
      },
      credentials: "include",
      body: isFormData
        ? (options.body as FormData)
        : options.body
          ? JSON.stringify(options.body)
          : undefined,
      signal: controller.signal,
    });

    const data = await response.json().catch(() => null);
    // body እያነበበ timeout ቢመጣ `.catch(() => null)` ስህተቱን ይውጠዋል፣
    // ያለዚህ ምልከታ እንደ ስኬት (data: null) ይመለስ ነበር
    if (controller.signal.aborted) {
      throw new DOMException("Request timed out", "AbortError");
    }
    return { ok: response.ok, status: response.status, data };
  } finally {
    clearTimeout(timer);
  }
}

// Refresh + ዳግም ሙከራ የማያደርጉ endpoints፦ credentials የሚቀበሉ ወይም ራሳቸው 401 የራሱ
// ትርጉም ያላቸው (ለምሳሌ "የተሳሳተ password")። /auth/me እና /auth/me/* ግን በ access token
// ስለሚሰሩ በዚህ ዝርዝር ውስጥ የሉም — ስለዚህ ጊዜው ሲያልፍ በራስ-ሰር refresh ያደርጋሉ
const NO_REFRESH_PATH_PREFIXES = [
  "/auth/login",
  "/auth/register",
  "/auth/refresh",
  "/auth/logout",
  "/auth/verify-email",
  "/auth/resend-verification",
  "/auth/request-password-reset",
  "/auth/reset-password",
  "/auth/google/",
];

function canRefreshFor(path: string): boolean {
  return !NO_REFRESH_PATH_PREFIXES.some((prefix) => path.startsWith(prefix));
}

export async function apiClient<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const explicitAuthHeader = options.headers?.Authorization;
  const storedToken = getStoredToken();
  const authHeader =
    explicitAuthHeader ?? (storedToken ? `Bearer ${storedToken}` : undefined);

  let result = await performFetch(path, options, authHeader);

  // Retried for any 401 that used the auto-attached STORED-token path
  // (not calls where the caller manages its own explicit token), and
  // never for /auth/* endpoints themselves. Always goes through the
  // SHARED refreshAccessToken() — never its own fetch — so it can never
  // race against AuthContext's own refresh attempt (see
  // refresh-coordinator.ts's comment for why that race mattered).
  if (result.status === 401 && !explicitAuthHeader && canRefreshFor(path)) {
    let newToken: string | null = null;
    try {
      newToken = await refreshAccessToken();
    } catch (err) {
      // Session በእርግጥ ካለቀ (401/403) ብቻ እናስወጣለን፤ ጊዜያዊ ችግር (network፣ 5xx)
      // ተጠቃሚውን አያስወጣም — ዋናው 401 ስህተት ለ caller ይመለሳል
      if (err instanceof RefreshError && err.sessionInvalid) {
        notifySessionExpired();
      }
    }
    // ዳግም ሙከራው ራሱ ቢወድቅ (ለምሳሌ network) ስህተቱ በ 401 ስር አይደበቅም
    if (newToken) {
      result = await performFetch(path, options, `Bearer ${newToken}`);
    }
  }

  if (!result.ok) {
    const wrapped = (
      result.data as { error?: { message?: string; code?: string } }
    )?.error;
    const message =
      wrapped?.message ??
      (result.data as { message?: string })?.message ??
      "An unexpected error occurred.";
    throw new ApiError(result.status, message, wrapped?.code);
  }

  return result.data as T;
}
