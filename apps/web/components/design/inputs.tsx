'use client';

import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { cn } from '@/lib/cn';

/**
 * Labelled native controls for dense staff forms (design.md > Forms: label above, help below).
 * The label names the control exactly; help text is linked with aria-describedby.
 * Inputs are 48 px on phones and tablets and 44 px on desktop (design.md > Forms).
 */
const control =
  'rounded-sm border border-rule-strong bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

function Wrap({
  id,
  label,
  help,
  className,
  children,
}: {
  id: string;
  label: string;
  help?: ReactNode;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    // min-w-0: a field never widens its grid column (a long option or value can't push the form,
    // and the page, wider than a phone's screen).
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <label htmlFor={id} className="text-dense font-medium text-ink">
        {label}
      </label>
      {children}
      {help && (
        <span id={`${id}-help`} className="text-dense text-ink-muted">
          {help}
        </span>
      )}
    </div>
  );
}

export function TextArea({
  label,
  help,
  className,
  ...props
}: { label: string; help?: ReactNode } & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <Wrap id={id} label={label} help={help} className={className}>
      <textarea
        id={id}
        aria-describedby={help ? `${id}-help` : undefined}
        className={cn(control, 'min-h-20 py-2')}
        {...props}
      />
    </Wrap>
  );
}

export function Select({
  label,
  help,
  options,
  className,
  ...props
}: {
  label: string;
  help?: ReactNode;
  options: readonly { value: string; label: string }[];
} & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <Wrap id={id} label={label} help={help} className={className}>
      <select
        id={id}
        aria-describedby={help ? `${id}-help` : undefined}
        className={cn(
          control,
          'w-full max-w-full min-w-0 truncate',
          props.multiple ? 'h-24 py-1' : 'h-12 lg:h-11',
        )}
        {...props}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Wrap>
  );
}

export function TextInput({
  label,
  help,
  className,
  ...props
}: { label: string; help?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <Wrap id={id} label={label} help={help} className={className}>
      <input
        id={id}
        aria-describedby={help ? `${id}-help` : undefined}
        className={cn(control, 'h-12 lg:h-11')}
        {...props}
      />
    </Wrap>
  );
}

export function Check({
  label,
  className,
  ...props
}: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={cn('flex min-h-11 items-center gap-2 text-dense text-ink', className)}>
      <input type="checkbox" className="size-5 accent-accent" {...props} />
      {label}
    </label>
  );
}

export function Hidden({ values }: { values: Record<string, string> }) {
  return (
    <>
      {Object.entries(values).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </>
  );
}
