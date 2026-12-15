'use client';

import { Button } from '@/components/ui/button';

/** Prints the batch sheet (the browser's print dialog also saves it as PDF). */
export function PrintButton({ label }: { label: string }) {
  return (
    <Button
      type="button"
      variant="secondary"
      className="shrink-0 whitespace-nowrap print:hidden"
      onClick={() => window.print()}
    >
      {label}
    </Button>
  );
}
