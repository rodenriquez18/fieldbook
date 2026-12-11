import { Label } from 'radix-ui';
import { CircleAlert } from 'lucide-react';
import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

/**
 * design.md > Forms: label above (14 px, 500), help below (muted), error below in --bad with an
 * icon and plain words. Inputs 48 px tall, 16 px text (no iOS zoom), 4 px radius, strong border,
 * 2 px accent focus ring. Numbers use inputmode="decimal" with the unit as a fixed suffix.
 */
export interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'size'> {
  label: string;
  help?: ReactNode | undefined;
  error?: ReactNode | undefined;
  unit?: string | undefined;
  /** Read-only target shown beside the actual value (target vs actual). */
  target?: ReactNode | undefined;
}

export function Field({ label, help, error, unit, target, className, ...input }: FieldProps) {
  const id = useId();
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const describedBy =
    [help ? helpId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <Label.Root htmlFor={id} className="text-dense font-medium text-ink">
        {label}
      </Label.Root>
      {target !== undefined && (
        <div className="rounded-sm bg-surface-sunken px-3 py-2 text-dense text-ink-muted">
          {target}
        </div>
      )}
      <div
        className={cn(
          'flex h-12 items-center rounded-sm border bg-surface focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent',
          error ? 'border-bad' : 'border-rule-strong',
        )}
      >
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className="h-full min-w-0 flex-1 bg-transparent px-3 text-body text-ink outline-none placeholder:text-ink-faint"
          {...input}
        />
        {unit && <span className="pr-3 text-body text-ink-muted">{unit}</span>}
      </div>
      {help && (
        <p id={helpId} className="text-dense text-ink-muted">
          {help}
        </p>
      )}
      {error && (
        <p id={errorId} className="flex items-center gap-1 text-dense text-bad">
          <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />
          {error}
        </p>
      )}
    </div>
  );
}
