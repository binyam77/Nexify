import { beforeEach, describe, expect, it } from "vitest";
import {
  clearPrivateOutbox,
  dequeue,
  enqueue,
  getQueue,
  hydratePrivateQueue,
  setQueueOwner,
  whenPrivateOutboxSaved,
} from "./offline-queue";
import type { QueuedMessage } from "./offline-queue";
import { clearSecureKeys } from "./secure-store";

const message = (
  id: string,
  scope: QueuedMessage["scope"],
  text: string,
): QueuedMessage => ({
  clientMessageId: id,
  scope,
  targetId: "target-1",
  text,
  createdAt: new Date().toISOString(),
});

// በ localStorage ውስጥ ያለ ጽሑፍ ሁሉ በአንድ ላይ
function everythingStored(): string {
  const parts: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key) parts.push(key, localStorage.getItem(key) ?? "");
  }
  return parts.join("\n");
}

// ገጽ ሲጫን፦ memory ይጸዳል፣ localStorage እና IndexedDB ይቀራሉ
function simulateReload(userId: string) {
  setQueueOwner(null);
  setQueueOwner(userId);
}

beforeEach(async () => {
  clearPrivateOutbox();
  await clearSecureKeys();
  localStorage.clear();
  setQueueOwner("u1");
});

describe("offline queue: private messages", () => {
  it("never writes a private message to localStorage as plain text", async () => {
    expect(enqueue(message("c1", "conversation", "secret message"))).toBe(true);
    await whenPrivateOutboxSaved();

    expect(everythingStored()).not.toContain("secret message");
    expect(localStorage.getItem("nexify_private_outbox:u1")).not.toBeNull();
  });

  it("keeps community messages as before (plain, readable)", () => {
    expect(enqueue(message("c1", "community", "hello community"))).toBe(true);
    expect(localStorage.getItem("nexify_offline_queue:u1")).toContain(
      "hello community",
    );
    expect(getQueue()).toHaveLength(1);
  });

  it("survives a page reload", async () => {
    enqueue(message("c1", "conversation", "secret message"));
    await whenPrivateOutboxSaved();

    simulateReload("u1");
    expect(getQueue()).toEqual([]); // ገና አልተመለሰም
    await hydratePrivateQueue();

    expect(getQueue().map((m) => m.text)).toEqual(["secret message"]);
  });

  it("does not show one user's private messages to another user", async () => {
    enqueue(message("c1", "conversation", "secret message"));
    await whenPrivateOutboxSaved();

    simulateReload("u2");
    await hydratePrivateQueue();
    expect(getQueue()).toEqual([]);

    simulateReload("u1");
    await hydratePrivateQueue();
    expect(getQueue()).toHaveLength(1);
  });

  it("removes the stored copy when the queue becomes empty", async () => {
    enqueue(message("c1", "conversation", "secret message"));
    await whenPrivateOutboxSaved();
    dequeue("c1");
    await whenPrivateOutboxSaved();

    expect(getQueue()).toEqual([]);
    expect(localStorage.getItem("nexify_private_outbox:u1")).toBeNull();
  });

  it("is gone for good after logout (data and key)", async () => {
    enqueue(message("c1", "conversation", "secret message"));
    await whenPrivateOutboxSaved();

    clearPrivateOutbox();
    await clearSecureKeys();

    expect(localStorage.getItem("nexify_private_outbox:u1")).toBeNull();
    setQueueOwner("u1");
    await hydratePrivateQueue();
    expect(getQueue()).toEqual([]);
  });

  it("starts empty (without throwing) when the stored data is damaged", async () => {
    localStorage.setItem("nexify_private_outbox:u1", "not json at all");
    await expect(hydratePrivateQueue()).resolves.toBeUndefined();
    expect(getQueue()).toEqual([]);
  });

  it("keeps messages queued before hydration finished", async () => {
    enqueue(message("c1", "conversation", "first"));
    await whenPrivateOutboxSaved();
    simulateReload("u1");

    enqueue(message("c2", "conversation", "typed right after reload"));
    await hydratePrivateQueue();

    expect(
      getQueue()
        .map((m) => m.text)
        .sort(),
    ).toEqual(["first", "typed right after reload"]);
  });
});

describe("offline queue: basics", () => {
  const minutesAgo = (n: number) =>
    new Date(Date.now() - n * 60_000).toISOString();
  const daysAgo = (n: number) =>
    new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
  it("does not queue anything without a signed-in owner", () => {
    setQueueOwner(null);
    expect(enqueue(message("c1", "conversation", "x"))).toBe(false);
    expect(enqueue(message("c2", "community", "x"))).toBe(false);
  });

  it("does not queue the same message twice", () => {
    enqueue(message("c1", "conversation", "x"));
    expect(enqueue(message("c1", "conversation", "x"))).toBe(true);
    expect(getQueue()).toHaveLength(1);
  });

  it("returns private and community messages together, oldest first", () => {
    const early = {
      ...message("a", "community", "1"),
      createdAt: minutesAgo(10),
    };
    const late = {
      ...message("b", "conversation", "2"),
      createdAt: minutesAgo(5),
    };
    enqueue(late);
    enqueue(early);
    expect(getQueue().map((m) => m.clientMessageId)).toEqual(["a", "b"]);
  });

  it("forgets community messages older than 3 days (they are not sent at a surprising moment)", () => {
    enqueue({ ...message("old", "community", "x"), createdAt: daysAgo(4) });
    enqueue({ ...message("new", "community", "y"), createdAt: minutesAgo(1) });
    expect(getQueue().map((m) => m.clientMessageId)).toEqual(["new"]);
  });
});
