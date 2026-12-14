'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { reportUnsentWork } from '@/lib/work/custody-actions';
import { outbox } from '@/lib/work/outbox';

const DEVICE_KEY = 'fieldbook-device-id';

/** A random id for this browser, shared by everyone who signs in on it (never a person's id). */
export function deviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

/**
 * How much of this user's work is saved on this device but not yet received (spec: Saved on the
 * device vs received). Shown as a banner, and reported so a supervisor can see a phone holding
 * unsent work before it's lost. Only this user's outbox is read: each user has their own (QA-043).
 */
export function UnsentWork({ userId }: { userId: string }) {
  const t = useTranslations('Work.unsent');
  const [count, setCount] = useState(0);
  useEffect(() => {
    let stopped = false;
    const check = async () => {
      if (typeof indexedDB === 'undefined') return;
      const items = await outbox.all(userId).catch(() => []);
      if (stopped) return;
      setCount(items.length);
      if (!navigator.onLine) return;
      const oldest = items
        .map((i) => i.savedAt)
        .filter((d): d is string => Boolean(d))
        .sort()[0];
      void reportUnsentWork({
        deviceId: deviceId(),
        deviceLabel: navigator.userAgent.slice(0, 120),
        count: items.length,
        oldest: oldest ?? null,
      }).catch(() => undefined);
    };
    void check();
    const timer = window.setInterval(() => void check(), 60_000);
    window.addEventListener('online', check);
    window.addEventListener('fieldbook-outbox', check);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('online', check);
      window.removeEventListener('fieldbook-outbox', check);
    };
  }, [userId]);
  if (count === 0) return null;
  return (
    <p
      role="status"
      className="border-b border-warn bg-warn-tint px-4 py-2 text-dense text-ink md:px-8"
    >
      {t('banner', { count })}
    </p>
  );
}
