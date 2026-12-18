import { getTranslations } from 'next-intl/server';
import { Badge } from '@/components/ui/badge';
import { gapText, SHOWN_FROM_MS } from '@/lib/work/clock-gap';

/**
 * The phone's clock gap when it sent a record (ADR 0009): shown when the phone's clock was a minute
 * or more off the server's, so a reviewer knows the times it showed the operator were off too.
 * Records sent before the gap was kept (null) show nothing.
 */
export async function ClockGap({ ms }: { ms: number | null | undefined }) {
  if (ms === null || ms === undefined || Math.abs(ms) < SHOWN_FROM_MS) return null;
  const t = await getTranslations('Work.clockGap');
  return <Badge tone="warn">{t(ms > 0 ? 'fast' : 'slow', { gap: gapText(ms) })}</Badge>;
}
