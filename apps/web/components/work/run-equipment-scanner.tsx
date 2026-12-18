'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Scanner } from '@/app/(app)/scan/scanner';
import { attachRunEquipment } from '@/lib/work/instrument-actions';

/** Scan (or type) a machine's QR label to put it on this run (ADR 0009). */
export function RunEquipmentScanner({ runId }: { runId: string }) {
  const router = useRouter();
  const t = useTranslations('Work.runEquipment');
  return (
    <Scanner
      text={{
        explain: t('explain'),
        typeId: t('typeId'),
        typeHelp: t('typeHelp'),
        submit: t('submit'),
        placeholder: 'EQ-1A2B3C4D',
      }}
      onScan={async (code, method) => {
        const r = await attachRunEquipment({ runId, code, method });
        if (!r.ok) return r.message;
        router.refresh();
        return null;
      }}
    />
  );
}
