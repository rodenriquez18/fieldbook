'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import type { ActionResult } from '@/lib/work/actions';

/** A button that runs one server action and shows the database's answer when it refuses. */
export function ActionButton({
  label,
  pendingLabel,
  run,
  variant = 'primary',
  block = false,
}: {
  label: string;
  pendingLabel: string;
  run: () => Promise<ActionResult<unknown>>;
  variant?: 'primary' | 'secondary';
  block?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant={variant}
        block={block}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await run();
            if (r.ok) {
              setError(null);
              router.refresh();
            } else setError(r.message);
          })
        }
      >
        {pending ? pendingLabel : label}
      </Button>
      {error && (
        <p role="alert" className="text-dense text-bad">
          {error}
        </p>
      )}
    </div>
  );
}
