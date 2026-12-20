import type { Chat } from "../types";
import { clearAllMessageCaches } from "./message-cache";
import { clearPrivateOutbox } from "./offline-queue";
// የ chat ዝርዝር በተጠቃሚ ተለይቶ ይቀመጣል — ያለ ግንኙነት ገጹ ሲከፈት ቻቶች እንዲታዩ።
// የተቀላቀልናቸው ብቻ ይቀመጣሉ (የ public ፍለጋ ውጤት አይደለም)።
const PREFIX = "nexify_chats_cache:";

function isChat(value: unknown): value is Chat {
  if (typeof value !== "object" || value === null) return false;
  const c = value as Record<string, unknown>;
  return (
    typeof c.id === "string" &&
    typeof c.name === "string" &&
    typeof c.isJoined === "boolean"
  );
}

export function loadCachedChats(userId: string | undefined): Chat[] {
  if (!userId) return [];
  try {
    const raw = localStorage.getItem(PREFIX + userId);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isChat) : [];
  } catch {
    return [];
  }
}

export function saveCachedChats(userId: string, chats: Chat[]): void {
  const slim = chats
    .filter((c) => c.isJoined)
    .map((c) => ({
      ...c,
      // የ 1:1 እና private group መልዕክት ጽሑፍ (ቅድመ-እይታ) በመሣሪያ ላይ አይቀመጥም
      ...(c.type === "chat" || c.type === "privateGroup"
        ? { lastMsgText: "", lastMsgSender: "" }
        : {}),
      typingUsers: undefined, // ጊዜያዊ ነው
      isOnline: undefined, // ያረጀ "online" መታየት የለበትም
      // base64 ፎቶ ማከማቻውን ይሞላል (~90KB በ chat)፤ ግንኙነት ሲመለስ ይታደሳል
      avatarUrl: c.avatarUrl?.startsWith("data:") ? undefined : c.avatarUrl,
    }));
  try {
    localStorage.setItem(PREFIX + userId, JSON.stringify(slim));
  } catch {
    /* ማከማቻ ሞልቷል — ችላ፣ ዝርዝሩ ከ server ይጫናል */
  }
}

// ሲወጡ (logout) ሁሉም ተጠቃሚዎች cache ይጸዳል
export function clearAllChatCaches(): void {
  clearAllMessageCaches();
  clearPrivateOutbox(); // የተመሳጠሩ ግላዊ ያልተላኩ መልዕክቶች እና ቁልፉ
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(PREFIX)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    /* ችላ */
  }
}
