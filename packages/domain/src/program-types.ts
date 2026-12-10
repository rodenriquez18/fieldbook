import { z } from 'zod';

/** Program types (spec: Experiment designer > program types and expert approval). */
export const PROGRAM_TYPES = [
  'draft',
  'synthetic_demo',
  'internal_test',
  'real_experiment',
] as const;
export const programTypeSchema = z.enum(PROGRAM_TYPES);
export type ProgramType = z.infer<typeof programTypeSchema>;

/** Only real experiments can ever be sold, paid with real money or enter a commercial release. */
export function isCommercial(type: ProgramType): boolean {
  return type === 'real_experiment';
}

/** Synthetic demos and internal tests write to the simulation ledger only (QA-053). */
export function usesSimulationLedger(type: ProgramType): boolean {
  return !isCommercial(type);
}

/** Expert approval is mandatory before publishing a real program (QA-031). */
export function requiresExpertApproval(type: ProgramType): boolean {
  return type === 'real_experiment';
}
