import type { Tone } from '@/lib/status';

/** Data uses an agreement allows or not (spec: Agreements and contracts > data ownership). */
export const USES = [
  'ai_training',
  'evaluation',
  'redistribution',
  'publication',
  'sublicensing',
] as const;

export const QUAL_TONE: Record<string, Tone> = { in_progress: 'warn', passed: 'ok', failed: 'bad' };
export const ITEM_TONE: Record<string, Tone> = {
  open: 'warn',
  passed: 'ok',
  escalated: 'info',
  failed: 'bad',
};
/** Items the database checks from the manufacturer's records; they can't be decided by hand. */
export const AUTO_ITEMS = [
  'calibration',
  'personnel',
  'device',
  'photography',
  'agreement',
  'data_rights',
];

export const calibrationState = (until: string | null, certificate: string, today: string) =>
  !until || !certificate ? 'none' : until < today ? 'expired' : 'valid';
