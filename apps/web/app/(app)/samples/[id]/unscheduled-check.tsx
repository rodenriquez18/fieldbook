'use client';

import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';

/**
 * The unscheduled-check form is mounted only when asked for while a check-in is due, so the page
 * never carries two copies of the same field labels (confusing for screen readers and for tests).
 */
export function UnscheduledCheck({
  startOpen,
  children,
}: {
  startOpen: boolean;
  children: ReactNode;
}) {
  const t = useTranslations('Work.sample');
  const [open, setOpen] = useState(startOpen);
  if (open) return <>{children}</>;
  return (
    <Button type="button" variant="secondary" className="self-start" onClick={() => setOpen(true)}>
      {t('unscheduledTitle')}
    </Button>
  );
}
