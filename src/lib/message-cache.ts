import type { Message } from "../types";

// የቅርብ መልዕክቶች በተጠቃሚ ተለይተው ይቀመጣሉ — ያለ ግንኙነት chat ሲከፈት ወዲያው እንዲታዩ።
// ሚዲያ ራሱ አይቀመጥም (URL ብቻ)። ሲወጡ (logout) እና chat ሲሰረዝ ይጸዳል።
const PREFIX = "nexify_msgs_cache_v2:";
const MAX_MESSAGES_PER_CHAT = 30;
const MAX_CHATS = 20;
const MAX_TOTAL_CHARS = 1_500_000; // ~1.5 MB (localStorage ~5 MB ከሌሎች cache ጋር ይጋራል)

interface Entry {
  savedAt: number;
  messages: Message[];
}
type CacheMap = Record<string, Entry>;

function isMessage(value: unknown): value is Message {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.id === "string" &&
    typeof m.text === "string" &&
    typeof m.isSentByMe === "boolean"
  );
}

function readMap(userId: string): CacheMap {
  try {
    const raw = localStorage.getItem(PREFIX + userId);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? (parsed as CacheMap)
      : {};
  } catch {
    return {};
  }
}

function writeMap(userId: string, map: CacheMap): void {
  // አዲሱ መጀመሪያ፤ ከ chat ብዛት እና ከጠቅላላ መጠን ጣሪያ ያለፈው አሮጌ ይጣላል
  const sorted = Object.entries(map).sort(
    ([, a], [, b]) => b.savedAt - a.savedAt,
  );
  const kept: CacheMap = {};
  let total = 0;
  let count = 0;
  for (const [chatId, entry] of sorted) {
    const size = JSON.stringify(entry).length;
    if (count >= MAX_CHATS || total + size > MAX_TOTAL_CHARS) continue;
    kept[chatId] = entry;
    total += size;
    count += 1;
  }
  try {
    localStorage.setItem(PREFIX + userId, JSON.stringify(kept));
  } catch {
    /* ማከማቻ ሞልቷል — ችላ፣ ከ server ይጫናል */
  }
}

export function loadCachedMessages(userId: string, chatId: string): Message[] {
  const entry = readMap(userId)[chatId];
  if (!entry || !Array.isArray(entry.messages)) return [];
  return entry.messages.filter(isMessage);
}

export function saveCachedMessages(
  userId: string,
  chatId: string,
  messages: Message[],
): void {
  const settled = messages
    .filter((m) => !m.pending) // ገና ያልተላኩ በ outbox ውስጥ ናቸው
    .slice(-MAX_MESSAGES_PER_CHAT)
    .map((m) => {
      const copy = { ...m };
      delete copy.pending;
      delete copy.cached;
      return copy;
    });
  const map = readMap(userId);
  if (settled.length === 0) {
    delete map[chatId];
  } else {
    map[chatId] = { savedAt: Date.now(), messages: settled };
  }
  writeMap(userId, map);
}

export function removeCachedMessages(userId: string, chatId: string): void {
  const map = readMap(userId);
  if (!(chatId in map)) return;
  delete map[chatId];
  writeMap(userId, map);
}

function removeKeysStartingWith(prefixes: string[]): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && prefixes.some((p) => key.startsWith(p))) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    /* ችላ */
  }
}

// ሲወጡ (logout) ወይም session ሲያልቅ ሁሉም ተጠቃሚዎች cache ይጸዳል

export function clearAllMessageCaches(): void {
  removeKeysStartingWith([PREFIX]);
}
