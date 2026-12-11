'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import type { ActionResult } from '@/lib/work/actions';

/**
 * A designer form: submits its fields to one server action and shows the database's answer.
 * `goTo` (e.g. "/programs/:id/design") navigates with the returned id on success.
 */
export function ActionForm({
  action,
  submitLabel,
  pendingLabel,
  children,
  variant = 'secondary',
  size = 'dense',
  reset = false,
  goTo,
  className,
}: {
  action: (fd: FormData) => Promise<ActionResult<unknown>>;
  submitLabel: string;
  pendingLabel?: string;
  children?: ReactNode;
  variant?: 'primary' | 'secondary' | 'tertiary' | 'destructive';
  size?: 'dense' | 'operator';
  reset?: boolean;
  goTo?: string;
  className?: string;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  return (
    <form
      ref={form}
      className={cn('flex flex-col gap-3', className)}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const r = await action(fd);
          if (!r.ok) {
            setError(r.message);
            setSaved(false);
            return;
          }
          setError(null);
          setSaved(true);
          if (reset) form.current?.reset();
          if (goTo && typeof r.data === 'string') router.push(goTo.replace(':id', r.data));
          else router.refresh();
        });
      }}
    >
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant={variant} size={size} disabled={pending}>
          {pending ? (pendingLabel ?? submitLabel) : submitLabel}
        </Button>
        {saved && !pending && !error && (
          <span role="status" className="text-dense text-ok">
            ✓
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="text-dense text-bad">
          {error}
        </p>
      )}
    </form>
  );
}
