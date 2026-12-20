import type { User } from "../context/AuthContext";

// ያለ ግንኙነት ገጹ ሲከፈት ተጠቃሚው እንዳይወጣ የ User መረጃ (ያለ token) በመሣሪያው ላይ ይቀመጣል።
// ⚠ ይህ ለ UI ብቻ ነው፤ ፈቃድን (role) backend ከ DB ራሱ ይወስናል።
const KEY = "nexify_cached_user";

function isCachedUser(value: unknown): value is User {
  if (typeof value !== "object" || value === null) return false;
  const u = value as Record<string, unknown>;
  return (
    typeof u.id === "string" &&
    typeof u.username === "string" &&
    typeof u.email === "string" &&
    typeof u.isVerified === "boolean" &&
    (u.role === "USER" || u.role === "MODERATOR" || u.role === "ADMIN")
  );
}

export function saveCachedUser(user: User): void {
  try {
    // email የግል መረጃ ነው፤ ለ ያለ-ግንኙነት ጅምር አያስፈልግም (ግንኙነት ሲመለስ ከ server ይሞላል)
    localStorage.setItem(KEY, JSON.stringify({ ...user, email: "" }));
  } catch {
    /* ማከማቻ ሞልቷል ወይም የለም — ችላ */
  }
}

export function loadCachedUser(): User | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isCachedUser(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function clearCachedUser(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ችላ */
  }
}
