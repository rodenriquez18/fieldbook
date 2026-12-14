'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { signOut } from '@/lib/auth/actions';
import { outbox } from '@/lib/work/outbox';

/**
 * Sign out, warning first when this user has work saved on the device that hasn't been received.
 * The work stays queued for this user only and sends the next time they sign in here (QA-043).
 * The count is read before the click: a form submit can only be stopped synchronously.
 */
export function SignOutButton({ userId, label }: { userId: string; label: string }) {
  const t = useTranslations('Work.unsent');
  const [unsent, setUnsent] = useState(0);
  const [warned, setWarned] = useState(false);
  useEffect(() => {
    const read = () =>
      void outbox
        .all(userId)
        .then((items) => setUnsent(items.length))
        .catch(() => setUnsent(0));
    read();
    window.addEventListener('fieldbook-outbox', read);
    return () => window.removeEventListener('fieldbook-outbox', read);
  }, [userId]);
  return (
    <form
      action={signOut}
      onSubmit={(e) => {
        if (unsent > 0 && !warned) {
          e.preventDefault();
          setWarned(true);
        }
      }}
      className="flex flex-col gap-3"
    >
      {warned && (
        <p role="alert" className="rounded-md border border-warn bg-warn-tint p-4 text-body">
          {t('signOutWarning', { count: unsent })}
        </p>
      )}
      <Button variant="secondary" className="self-start">
        {warned ? t('signOutAnyway') : label}
      </Button>
    </form>
  );
}
