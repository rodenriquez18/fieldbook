import { cn } from '@/lib/cn';

/** Loading placeholder shaped like the final layout (design.md: skeletons, not spinners). */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('animate-pulse rounded-sm bg-surface-sunken', className)} />
  );
}
