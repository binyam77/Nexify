import type { MessageMediaType } from "../api/community.api";
import {
  clearSecureKeys,
  decryptJson,
  encryptJson,
  isSecureStoreAvailable,
} from "./secure-store";
import type { EncryptedPayload } from "./secure-store";

// ============================================================================
// OFFLINE MESSAGE QUEUE
//
// localStorage-backed so a queued message survives a page refresh/app close
// while network is down — not just in-memory (per explicit decision).
//
// Duplicate-safety ("እንዳይደጋገም"): every queued item carries a stable
// `clientMessageId`, generated ONCE at enqueue time and reused on every
// retry. The backend's (userId, clientMessageId) unique constraint — same
// mechanism as the Chat domain's idempotent send — makes a message that
// was actually persisted but whose ack was lost a safe no-op on retry,
// rather than a duplicate post.
// ============================================================================

// ቁልፉ በተጠቃሚ ተለይቷል — ያለዚያ ከመውጣት በኋላ የገባ ሌላ ተጠቃሚ የቀደመው ሰው
// መልዕክቶችን በራሱ ስም ይልካል (እና ጽሑፉ በመሣሪያው ላይ ይቀራል)
const STORAGE_PREFIX = "nexify_offline_queue:";


const MAX_QUEUE_LENGTH = 100;
// ከዚህ በላይ የቆየ መልዕክት ባልተጠበቀ ሰዓት እንዳይላክ ይወገዳል
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

export interface QueuedMessage {
  clientMessageId: string;
  scope: "community" | "conversation";
  targetId: string; // communityId or conversationId, depending on scope
  text?: string;
  mediaUrl?: string;
  mediaType?: MessageMediaType;
  createdAt: string; // for display ordering only — server createdAt is authoritative once sent
}

let ownerUserId: string | null = null;
// ግላዊ (1:1 እና private group) መልዕክቶች — በ memory፤ ቋሚ ቅጂያቸው የተመሳጠረ ብቻ ነው
let privateQueue: QueuedMessage[] = [];
let privateHydrated = false;

/** የገባው ተጠቃሚ — ከማንኛውም getQueue/enqueue በፊት መጠራት አለበት። null = የገባ የለም። */
export function setQueueOwner(userId: string | null): void {
  // በየ render ይጠራል፤ ባለቤቱ ሲቀየር ብቻ ይሠራል
  if (ownerUserId === userId) return;
  ownerUserId = userId;
  privateQueue = []; // የሌላ ተጠቃሚ ግላዊ መልዕክት በ memory ውስጥ እንዳይቀር
  privateHydrated = false;
}

function storageKey(): string | null {
  return ownerUserId ? `${STORAGE_PREFIX}${ownerUserId}` : null;
}

function isQueuedMessage(value: unknown): value is QueuedMessage {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.clientMessageId === "string" &&
    (m.scope === "community" || m.scope === "conversation") &&
    typeof m.targetId === "string" &&
    typeof m.createdAt === "string" &&
    (m.text === undefined || typeof m.text === "string") &&
    (m.mediaUrl === undefined || typeof m.mediaUrl === "string")
  );
}

function readPlainQueue(): QueuedMessage[] {
  const key = storageKey();
  if (!key) return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed.filter(
      (m): m is QueuedMessage =>
        isQueuedMessage(m) &&
        now - new Date(m.createdAt).getTime() < MAX_AGE_MS &&
        // የድሮ ቅርጸት (base64/blob ሚዲያ) — server አይቀበለውም፣ ለዘላለም እንዳይሞከር ይወገዳል
        !/^(?:data|blob):/i.test(m.mediaUrl ?? ""),
    );
  } catch (e) {
    console.error("Failed to read offline queue from localStorage:", e);
    return [];
  }
}

/** true = ተቀምጧል፤ false = አልተቻለም (ማከማቻ ሞልቷል፣ ባለቤት የለም፣ ወይም ወረፋው ሙሉ ነው) */
function saveQueue(queue: QueuedMessage[]): boolean {
  const key = storageKey();
  if (!key) return false;
  try {
    localStorage.setItem(key, JSON.stringify(queue));
    return true;
  } catch (e) {
    console.error("Failed to persist offline queue to localStorage:", e);
    return false;
  }
}

// ሁሉም ያልተላኩ መልዕክቶች (የ Channel/Group ከ localStorage፣ ግላዊ ከ memory)
export function getQueue(): QueuedMessage[] {
  const community = readPlainQueue().filter((m) => m.scope === "community");
  return [...community, ...privateQueue].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
}

/** true = በወረፋው ውስጥ አለ (አዲስ ወይም ቀድሞ የነበረ)፣ false = ማስቀመጥ አልተቻለም። */
export function enqueue(message: QueuedMessage): boolean {
  if (!ownerUserId) return false;
  const all = getQueue();
  if (all.some((m) => m.clientMessageId === message.clientMessageId)) {
    return true;
  }
  if (all.length >= MAX_QUEUE_LENGTH) return false;

  // ግላዊ መልዕክት በጽሑፍ localStorage ውስጥ በፍጹም አይጻፍም (በ memory + በተመሳጠረ ማከማቻ ብቻ)
  if (message.scope === "conversation") {
    privateQueue = [...privateQueue, message];
    schedulePrivatePersist(); // ማከማቻ ባይኖር እንኳ በ memory ውስጥ ይቆያል
    return true;
  }
  return saveQueue([...readPlainQueue(), message]);
}

/** Removes a single item once it has been successfully sent (or confirmed as a duplicate-of-already-sent by the backend). */
export function dequeue(clientMessageId: string): void {
  if (privateQueue.some((m) => m.clientMessageId === clientMessageId)) {
    privateQueue = privateQueue.filter(
      (m) => m.clientMessageId !== clientMessageId,
    );
    schedulePrivatePersist();
  }
  const plain = readPlainQueue();
  if (plain.some((m) => m.clientMessageId === clientMessageId)) {
    saveQueue(plain.filter((m) => m.clientMessageId !== clientMessageId));
  }
}

export function generateClientMessageId(): string {
  // crypto.randomUUID() is available in all modern browsers this app targets.
  return crypto.randomUUID();
}
// ============================================================================
// ግላዊ መልዕክቶች፦ የተመሳጠረ ቋሚ ማከማቻ
// ============================================================================
const PRIVATE_BLOB_PREFIX = "nexify_private_outbox:";

const privateKeyId = (userId: string) => `outbox:${userId}`;

let persistChain: Promise<void> = Promise.resolve();

// ለውጦች በተራ ይጻፋሉ (ሁለት ጽሑፍ እርስ በርስ እንዳይተካኩ)
function schedulePrivatePersist(): void {
  const userId = ownerUserId;
  if (!userId || !isSecureStoreAvailable()) return;
  persistChain = persistChain.then(async () => {
    if (ownerUserId !== userId) return; // ተጠቃሚ ተቀይሯል/ወጥቷል
    const blobKey = `${PRIVATE_BLOB_PREFIX}${userId}`;
    try {
      if (privateQueue.length === 0) {
        localStorage.removeItem(blobKey);
        return;
      }
      const payload = await encryptJson(privateKeyId(userId), privateQueue);
      if (ownerUserId !== userId) return;
      localStorage.setItem(blobKey, JSON.stringify(payload));
    } catch (error) {
      console.error("Failed to save the encrypted outbox:", error);
    }
  });
}

// ለ tests እና ለዝግጁነት፦ የተጠባበቁ ጽሑፎች እስኪጨርሱ
export function whenPrivateOutboxSaved(): Promise<void> {
  return persistChain;
}

/**
 * ከመሣሪያ ላይ የተመሳጠሩ ግላዊ መልዕክቶችን ወደ memory ይመልሳል (ገጹ ሲጫን አንድ ጊዜ)።
 * ከዚህ በፊት በጽሑፍ ተቀምጠው የነበሩ ግላዊ መልዕክቶች ካሉ ወደ memory ተዛውረው ከ localStorage ይወገዳሉ።
 */
export async function hydratePrivateQueue(): Promise<void> {
  const userId = ownerUserId;
  if (!userId || privateHydrated) return;
  privateHydrated = true;

  // የተመሳጠረውን ማንበብ
  let restored: QueuedMessage[] = [];
  if (isSecureStoreAvailable()) {
    try {
      const raw = localStorage.getItem(`${PRIVATE_BLOB_PREFIX}${userId}`);
      if (raw) {
        const items = await decryptJson<unknown[]>(
          privateKeyId(userId),
          JSON.parse(raw) as EncryptedPayload,
        );
        if (Array.isArray(items)) restored = items.filter(isQueuedMessage);
      }
    } catch {
      /* የተበላሸ ጽሑፍ — ችላ፣ ባዶ ይጀምራል */
    }
  }
  if (ownerUserId !== userId) return; // ባለፈበት ጊዜ ተጠቃሚ ተቀይሯል

  // ማዋሃድ (ሳይደገሙ፣ ያረጁትን ሳይጨምሩ)
  const byId = new Map<string, QueuedMessage>();
  const now = Date.now();
  for (const m of [...restored, ...privateQueue]) {
    if (m.scope !== "conversation") continue;
    if (now - new Date(m.createdAt).getTime() >= MAX_AGE_MS) continue;
    if (!byId.has(m.clientMessageId)) byId.set(m.clientMessageId, m);
  }
  privateQueue = [...byId.values()];
}

// ሲወጡ (logout) ወይም session ሲያልቅ፦ ግላዊ መልዕክቶች እና ቁልፉ ይጠፋሉ
export function clearPrivateOutbox(): void {
  privateQueue = [];
  privateHydrated = false;
  ownerUserId = null; // የሚጠባበቅ ጽሑፍ ከመውጣት በኋላ እንዳይጻፍ
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(PRIVATE_BLOB_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    /* ችላ */
  }
  void clearSecureKeys();
}
