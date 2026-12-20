import { beforeEach, describe, expect, it } from "vitest";
import {
  clearSecureKeys,
  decryptJson,
  encryptJson,
  isSecureStoreAvailable,
} from "./secure-store";

function readStoredKey(keyId: string): Promise<CryptoKey | undefined> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("nexify-secure", 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = db
        .transaction("keys", "readonly")
        .objectStore("keys")
        .get(keyId);
      request.onsuccess = () => {
        db.close();
        resolve(request.result as CryptoKey | undefined);
      };
      request.onerror = () => {
        db.close();
        reject(request.error);
      };
    };
  });
}

beforeEach(async () => {
  await clearSecureKeys();
});

describe("secure-store", () => {
  it("is available in the test environment", () => {
    expect(isSecureStoreAvailable()).toBe(true);
  });

  it("encrypts and decrypts a value", async () => {
    const payload = await encryptJson("outbox:u1", { text: "secret message" });
    await expect(decryptJson("outbox:u1", payload)).resolves.toEqual({
      text: "secret message",
    });
  });

  it("does not leave the plain text in the stored payload", async () => {
    const payload = await encryptJson("outbox:u1", { text: "secret message" });
    expect(JSON.stringify(payload)).not.toContain("secret message");
    expect(atob(payload.data)).not.toContain("secret message");
  });

  it("uses a new random iv every time", async () => {
    const a = await encryptJson("outbox:u1", { n: 1 });
    const b = await encryptJson("outbox:u1", { n: 1 });
    expect(a.iv).not.toBe(b.iv);
    expect(a.data).not.toBe(b.data);
  });

  it("returns null (and does not throw) when the data was tampered with", async () => {
    const payload = await encryptJson("outbox:u1", { text: "x" });
    const tail = payload.data.endsWith("AAAA") ? "BBBB" : "AAAA";
    const tampered = { ...payload, data: payload.data.slice(0, -4) + tail };
    await expect(decryptJson("outbox:u1", tampered)).resolves.toBeNull();
  });

  it("cannot decrypt another user's payload, even when that user has a key", async () => {
    const payload = await encryptJson("outbox:u1", { text: "x" });
    await encryptJson("outbox:u2", { text: "y" }); // u2 ቁልፍ አለው
    await expect(decryptJson("outbox:u2", payload)).resolves.toBeNull();
  });

  it("cannot decrypt once the keys are cleared (logout)", async () => {
    const payload = await encryptJson("outbox:u1", { text: "x" });
    await clearSecureKeys();
    await expect(decryptJson("outbox:u1", payload)).resolves.toBeNull();
  });

  it("keeps the key non-extractable", async () => {
    await encryptJson("outbox:u1", { text: "x" });
    const key = await readStoredKey("outbox:u1");
    expect(key).toBeDefined();
    expect(key?.extractable).toBe(false);
    expect(key?.algorithm.name).toBe("AES-GCM");
  });

  it("rejects an unknown payload version", async () => {
    await expect(
      decryptJson("outbox:u1", { v: 2, iv: "", data: "" } as never),
    ).resolves.toBeNull();
  });
});
