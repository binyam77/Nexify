// የተመሳጠረ ማከማቻ፦ AES-GCM ቁልፍ "ሊወጣ የማይችል" (non-extractable) ሆኖ በ IndexedDB ውስጥ ይቀመጣል፤
// ጽሑፉ ደግሞ በዚያ ቁልፍ ተመስጥሮ በ localStorage ይቀመጣል። DevTools ውስጥ ሲታይ ምስጢራዊ ጽሑፍ ብቻ ነው።
// ⚠ በገጹ ላይ ጎጂ ስክሪፕት (XSS) ቢሰራ ቁልፉን ተጠቅሞ መፍታት ይችላል — ከዚያ አይከላከልም።
// crypto.subtle የሚገኘው በ HTTPS ወይም localhost ብቻ ነው።

const DB_NAME = "nexify-secure";
const STORE = "keys";

export interface EncryptedPayload {
  v: 1;
  iv: string;
  data: string;
}

export function isSecureStoreAvailable(): boolean {
  return (
    typeof indexedDB !== "undefined" &&
    typeof crypto !== "undefined" &&
    typeof crypto.subtle !== "undefined"
  );
}

function toBase64(bytes: Uint8Array): string {
  let text = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    text += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(text);
}

function fromBase64(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getKey(
  keyId: string,
  createIfMissing: boolean,
): Promise<CryptoKey | null> {
  const db = await openDb();
  try {
    const readTx = db.transaction(STORE, "readonly");
    const existing = (await requestToPromise(
      readTx.objectStore(STORE).get(keyId),
    )) as CryptoKey | undefined;
    if (existing) return existing;
    if (!createIfMissing) return null;

    // ሊወጣ የማይችል ቁልፍ (extractable = false)
    const fresh = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );

    // ሌላ tab ቀድሞ ፈጥሮ ከሆነ የእሱን እንጠቀማለን (ሁለት ቁልፍ እርስ በርስ እንዳይተካኩ)
    const writeTx = db.transaction(STORE, "readwrite");
    const store = writeTx.objectStore(STORE);
    const raced = (await requestToPromise(store.get(keyId))) as
      | CryptoKey
      | undefined;
    if (raced) return raced;
    store.put(fresh, keyId);
    await txDone(writeTx);
    return fresh;
  } finally {
    db.close();
  }
}

export async function encryptJson(
  keyId: string,
  value: unknown,
): Promise<EncryptedPayload> {
  const key = await getKey(keyId, true);
  if (!key) throw new Error("Could not get an encryption key.");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(value));
  const cipher = await crypto.subtle.encrypt(
    // keyId በ additionalData ውስጥ፦ የአንድ ተጠቃሚ ጽሑፍ ለሌላ ተጠቃሚ ቁልፍ አይፈታም
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(keyId) },
    key,
    plain,
  );
  return { v: 1, iv: toBase64(iv), data: toBase64(new Uint8Array(cipher)) };
}

// መፍታት ካልተቻለ (ቁልፍ የለም፣ ጽሑፍ ተበላሽቷል/ተቀይሯል) null ይመልሳል፣ አይጥልም
export async function decryptJson<T>(
  keyId: string,
  payload: EncryptedPayload,
): Promise<T | null> {
  try {
    if (!payload || payload.v !== 1) return null;
    const key = await getKey(keyId, false);
    if (!key) return null;
    const plain = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: fromBase64(payload.iv),
        additionalData: new TextEncoder().encode(keyId),
      },
      key,
      fromBase64(payload.data),
    );
    return JSON.parse(new TextDecoder().decode(plain)) as T;
  } catch {
    return null;
  }
}

// ሲወጡ (logout)፦ ሁሉም ቁልፎች ይጠፋሉ — ከዚያ በኋላ የተመሳጠረ ጽሑፍ መፍታት አይቻልም
export function clearSecureKeys(): Promise<void> {
  if (typeof indexedDB === "undefined") return Promise.resolve();
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
}
