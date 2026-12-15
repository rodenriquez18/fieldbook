'use client';

import { useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { createDownloadLink } from '@/lib/releases/actions';

/** Create a buyer link; the full link is shown once, here, and never stored. */
export function DownloadLinkForm({ releaseId }: { releaseId: string }) {
  const t = useTranslations('Work.release.links');
  const ids = { recipient: useId(), days: useId(), link: useId() };
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const control =
    'h-12 rounded-sm border border-rule-strong bg-surface px-3 text-body text-ink lg:h-11';
  return (
    <form
      aria-label={t('create')}
      className="flex flex-col gap-3 rounded-md border border-rule bg-surface p-3"
      action={(fd) =>
        start(async () => {
          setError(null);
          setLink(null);
          const r = await createDownloadLink(fd);
          if (r.ok) setLink(r.data);
          else setError(r.message);
        })
      }
    >
      <input type="hidden" name="releaseId" value={releaseId} />
      <div className="grid gap-3 md:grid-cols-[1fr_160px]">
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.recipient} className="text-dense font-medium text-ink">
            {t('recipient')}
          </label>
          <input id={ids.recipient} name="recipient" required maxLength={200} className={control} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.days} className="text-dense font-medium text-ink">
            {t('days')}
          </label>
          <input
            id={ids.days}
            name="days"
            type="number"
            min={1}
            max={30}
            defaultValue={7}
            required
            className={control}
          />
        </div>
      </div>
      <div>
        <Button type="submit" variant="secondary" disabled={pending}>
          {t('create')}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-dense text-bad">
          {error}
        </p>
      )}
      {link && (
        <div role="status" className="flex flex-col gap-1 rounded-sm bg-ok-tint p-3">
          <label htmlFor={ids.link} className="text-dense font-medium text-ink">
            {t('shownOnce')}
          </label>
          <input
            id={ids.link}
            readOnly
            value={link}
            className={`${control} font-mono`}
            onFocus={(e) => e.currentTarget.select()}
          />
        </div>
      )}
    </form>
  );
}
