import { Slot } from 'radix-ui';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

/**
 * design.md > Buttons: primary = accent fill; secondary = surface with strong border; tertiary =
 * text. Heights 48 px (operator, also the minimum touch target) or 40 px (dense desktop).
 * Only one primary button per view.
 */
const button = cva(
  'inline-flex items-center justify-center gap-2 rounded-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 select-none',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-on-accent hover:bg-accent-hover',
        secondary: 'bg-surface text-ink border border-rule-strong hover:bg-surface-sunken',
        tertiary: 'text-accent underline-offset-4 hover:underline',
        destructive: 'bg-bad text-on-accent hover:opacity-90',
      },
      size: {
        operator: 'h-12 px-5 text-body',
        // 44 px touch target on phones and tablets; 40 px dense on desktop (design.md > Buttons).
        dense: 'h-11 px-4 text-dense lg:h-10',
      },
      block: { true: 'w-full', false: '' },
    },
    defaultVariants: { variant: 'primary', size: 'operator', block: false },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof button> {
  asChild?: boolean;
}

export function Button({
  className,
  variant,
  size,
  block,
  asChild = false,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : 'button';
  return <Comp className={cn(button({ variant, size, block }), className)} {...props} />;
}
