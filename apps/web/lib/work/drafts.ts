'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Form drafts on the device (spec: Operator experience > "Drafts save automatically every few
 * seconds, stored per user and hidden from anyone else who signs in on the same device"; EC-01;
 * "Drafts never submitted expire after 14 days"). Drafts live in IndexedDB, in a database named
 * for the signed-in user, separate from the outbox of completed work (which never expires).
 * Photos aren't part of a draft: the camera keeps a photo only until it's submitted.
 */
export const DRAFT_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const AUTOSAVE_MS = 2000;

export interface StoredDraft<T> {
  readonly key: string;
  readonly data: T;
  readonly savedAt: string;
}

/** A draft older than 14 days is dropped, never restored. */
export function isExpired(savedAt: string, now: number = Date.now()): boolean {
  const t = Date.parse(savedAt);
  return !Number.isFinite(t) || now - t > DRAFT_TTL_MS;
}

const STORE = 'drafts';

function open(userId: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(`fieldbook-drafts-${userId}`, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'key' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('drafts unavailable'));
  });
}

async function run<T>(
  userId: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open(userId);
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('drafts error'));
  }).finally(() => db.close());
}

export const drafts = {
  async load<T>(userId: string, key: string): Promise<StoredDraft<T> | null> {
    const d = (await run(userId, 'readonly', (s) => s.get(key))) as StoredDraft<T> | undefined;
    if (!d) return null;
    if (isExpired(d.savedAt)) {
      await drafts.clear(userId, key);
      return null;
    }
    return d;
  },
  save<T>(userId: string, key: string, data: T): Promise<IDBValidKey> {
    return run(userId, 'readwrite', (s) => s.put({ key, data, savedAt: new Date().toISOString() }));
  },
  clear(userId: string, key: string): Promise<undefined> {
    return run(userId, 'readwrite', (s) => s.delete(key));
  },
  /** Drop every expired draft of this user (called when a form opens). */
  async prune(userId: string): Promise<void> {
    const all = (await run(userId, 'readonly', (s) => s.getAll())) as StoredDraft<unknown>[];
    for (const d of all) if (isExpired(d.savedAt)) await drafts.clear(userId, d.key);
  },
};

/**
 * Restore a form's draft when it opens, then save it a moment after each change. `restore` gets the
 * saved data once. Disabled (no-op) without a user, e.g. in the designer's preview.
 */
export function useDraft<T>(
  userId: string | null | undefined,
  key: string,
  value: T,
  restore: (data: T) => void,
): { restoredAt: string | null; clear: () => Promise<void> } {
  const [restoredAt, setRestoredAt] = useState<string | null>(null);
  const loaded = useRef(false);
  const restoreRef = useRef(restore);
  restoreRef.current = restore;

  useEffect(() => {
    if (!userId || typeof indexedDB === 'undefined') return;
    let live = true;
    void drafts
      .prune(userId)
      .then(() => drafts.load<T>(userId, key))
      .then((d) => {
        if (!live) return;
        if (d) {
          restoreRef.current(d.data);
          setRestoredAt(d.savedAt);
        }
        loaded.current = true;
      })
      .catch(() => {
        loaded.current = true;
      });
    return () => {
      live = false;
    };
  }, [userId, key]);

  useEffect(() => {
    if (!userId || !loaded.current || typeof indexedDB === 'undefined') return;
    const timer = setTimeout(
      () => void drafts.save(userId, key, value).catch(() => undefined),
      AUTOSAVE_MS,
    );
    return () => clearTimeout(timer);
  }, [userId, key, value]);

  return {
    restoredAt,
    clear: async () => {
      if (userId && typeof indexedDB !== 'undefined')
        await drafts.clear(userId, key).catch(() => undefined);
    },
  };
}
