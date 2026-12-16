import 'server-only';
import { observationDisplayStatus } from '@fieldbook/domain';
import type { ActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';

/**
 * The manufacturer's task list (spec: Operator experience > Today's work). Everything is read as
 * the signed-in user, so RLS limits it to their own company's work.
 */
export type Task =
  | { kind: 'accept_agreement'; href: string; program: string; synthetic: boolean }
  | { kind: 'commit_run'; href: string; run: string; program: string; synthetic: boolean }
  | { kind: 'log_production'; href: string; run: string; program: string; synthetic: boolean }
  | { kind: 'label_sample'; href: string; sample: string; synthetic: boolean }
  | {
      kind: 'observation';
      href: string;
      sample: string;
      day: number;
      status: 'due' | 'overdue';
      dueBy: string;
      synthetic: boolean;
    }
  | { kind: 'correction'; href: string; run: string; note: string; synthetic: boolean }
  | { kind: 'supervisor_check'; href: string; run: string; program: string; synthetic: boolean }
  | { kind: 'supervisor_returned'; href: string; run: string; note: string; synthetic: boolean }
  | {
      kind: 'checklist';
      href: string;
      title: string;
      dueDate: string | null;
      overdue: boolean;
      synthetic: boolean;
    };

export interface TaskSummary {
  readonly tasks: readonly Task[];
  readonly dueToday: number;
  readonly overdue: number;
  readonly needsCorrection: number;
}

export function isManufacturer(user: Pick<ActiveUser, 'memberships'>): boolean {
  return user.memberships.some((m) => m.organizationKind === 'manufacturer');
}

export function isExpertPartner(user: Pick<ActiveUser, 'memberships'>): boolean {
  return user.memberships.some((m) => m.organizationKind === 'expert_partner');
}

export function isStaff(user: Pick<ActiveUser, 'memberships'>): boolean {
  return user.memberships.some((m) => m.organizationKind === 'datafield');
}

export async function loadTasks(user: ActiveUser, now = new Date()): Promise<TaskSummary> {
  const supabase = await createClient();
  const owner = user.memberships.some((m) => m.roles.includes('company_owner'));
  const commits = user.memberships.some(
    (m) => m.roles.includes('company_owner') || m.roles.includes('supervisor'),
  );

  const [
    { data: agreements },
    { data: runs },
    { data: samples },
    { data: observations },
    { data: checklist },
    { data: holds },
  ] = await Promise.all([
    supabase
      .from('agreements')
      .select('id, version, programs ( code, program_type ), agreement_acceptances ( id )')
      .order('version', { ascending: false }),
    supabase
      .from('runs')
      .select(
        'id, code, stage, quality_status, programs ( code, program_type ), reviews ( decision, note, revision )',
      )
      .not('assignment_id', 'is', null)
      .order('run_number'),
    supabase
      .from('samples')
      .select('id, code, status, runs ( programs ( program_type ) )')
      .eq('status', 'awaiting_label')
      .order('code'),
    supabase
      .from('observations')
      .select(
        'id, sample_id, day_offset, status, window_start, window_end, late_until, samples ( code, runs ( programs ( program_type ) ) )',
      )
      .eq('kind', 'scheduled')
      .in('status', ['scheduled', 'needs_correction'])
      .order('window_start'),
    // Manual checklist tasks, including retained samples to ship (M15).
    supabase
      .from('checklist_items')
      .select('id, title, due_date, programs ( program_type )')
      .eq('status', 'open')
      .order('due_date', { nullsFirst: false }),
    // The supervisor step (Rod: option A): work waiting for a check, and work sent back.
    supabase
      .from('supervisor_holds')
      .select('run_id, status, note, runs ( code, programs ( code, program_type ) )')
      .in('status', ['with_supervisor', 'returned'])
      .order('submitted_at'),
  ]);

  const tasks: Task[] = [];
  const seenPrograms = new Set<string>();
  for (const a of agreements ?? []) {
    const code = a.programs?.code ?? '';
    if (seenPrograms.has(code)) continue; // latest version only
    seenPrograms.add(code);
    if (owner && !a.agreement_acceptances)
      tasks.push({
        kind: 'accept_agreement',
        href: `/agreements/${a.id}`,
        program: code,
        synthetic: a.programs?.program_type !== 'real',
      });
  }
  let needsCorrection = 0;
  for (const r of runs ?? []) {
    const synthetic = r.programs?.program_type !== 'real';
    const program = r.programs?.code ?? '';
    if (r.stage === 'planned' && commits)
      tasks.push({
        kind: 'commit_run',
        href: `/runs/${r.id}`,
        run: r.code ?? '',
        program,
        synthetic,
      });
    if (r.stage === 'committed')
      tasks.push({
        kind: 'log_production',
        href: `/runs/${r.id}`,
        run: r.code ?? '',
        program,
        synthetic,
      });
    if (r.quality_status === 'needs_correction') {
      needsCorrection++;
      const last = [...r.reviews].sort((x, y) => y.revision - x.revision)[0];
      tasks.push({
        kind: 'correction',
        href: `/runs/${r.id}`,
        run: r.code ?? '',
        note: last?.note ?? '',
        synthetic,
      });
    }
  }
  // One task per run: a run with several held check-ins is checked in one place.
  const holdRuns = new Set<string>();
  for (const h of holds ?? []) {
    const key = `${h.status}:${h.run_id}`;
    if (holdRuns.has(key)) continue;
    holdRuns.add(key);
    const synthetic = h.runs?.programs?.program_type !== 'real';
    if (h.status === 'with_supervisor' && commits)
      tasks.push({
        kind: 'supervisor_check',
        href: `/runs/${h.run_id}`,
        run: h.runs?.code ?? '',
        program: h.runs?.programs?.code ?? '',
        synthetic,
      });
    if (h.status === 'returned')
      tasks.push({
        kind: 'supervisor_returned',
        href: `/runs/${h.run_id}`,
        run: h.runs?.code ?? '',
        note: h.note,
        synthetic,
      });
  }
  for (const s of samples ?? [])
    tasks.push({
      kind: 'label_sample',
      href: `/samples/${s.id}`,
      sample: s.code,
      synthetic: s.runs?.programs?.program_type !== 'real',
    });

  let dueToday = 0;
  let overdue = 0;
  for (const o of observations ?? []) {
    const status = observationDisplayStatus(
      {
        status: o.status,
        windowStart: o.window_start,
        windowEnd: o.window_end,
        lateUntil: o.late_until,
      },
      now,
    );
    if (status !== 'due' && status !== 'overdue') continue;
    if (status === 'due') dueToday++;
    else overdue++;
    tasks.push({
      kind: 'observation',
      href: `/samples/${o.sample_id}`,
      sample: o.samples?.code ?? '',
      day: o.day_offset ?? 0,
      status,
      dueBy: (status === 'due' ? o.window_end : o.late_until) ?? '',
      synthetic: o.samples?.runs?.programs?.program_type !== 'real',
    });
  }
  const today = now.toISOString().slice(0, 10);
  for (const c of checklist ?? []) {
    const late = c.due_date !== null && c.due_date < today;
    if (c.due_date === today) dueToday++;
    if (late) overdue++;
    tasks.push({
      kind: 'checklist',
      href: `/checklist/${c.id}`,
      title: c.title,
      dueDate: c.due_date,
      overdue: late,
      synthetic: c.programs?.program_type !== 'real',
    });
  }
  return { tasks, dueToday, overdue, needsCorrection };
}
