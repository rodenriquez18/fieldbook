import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, TextInput } from '@/components/design/inputs';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { requireActiveUser } from '@/lib/auth/session';
import { closeChecklistItem, completeChecklistItem } from '@/lib/checklist/actions';
import type { Tone } from '@/lib/status';
import { createClient } from '@/lib/supabase/server';
import { isManufacturer } from '@/lib/work/tasks';
import { canDesign, datafieldRoles } from '@/lib/work/staff';
import { ProofUpload } from './proof-upload';

const TONE: Record<string, Tone> = { open: 'info', done: 'ok', not_applicable: 'neutral' };

/**
 * One checklist task (spec: Instructions and checklist): what to do, by when, and its proof. The
 * manufacturer uploads the proof and marks it done; a designer can close it as not applicable.
 */
export default async function ChecklistItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser();
  const t = await getTranslations('Checklist');
  const s = await getTranslations('Status');
  const format = await getFormatter();
  const supabase = await createClient();
  const { data: item } = await supabase
    .from('checklist_items')
    .select(
      'id, kind, title, instructions, due_date, requires_proof, status, proof_file_name, proof_received_at, completed_at, note, runs ( id, code ), samples ( id, code ), programs ( code, program_type )',
    )
    .eq('id', id)
    .maybeSingle();
  if (!item) notFound();
  const maker = isManufacturer(user);
  const designer = canDesign(datafieldRoles(user));
  const open = item.status === 'open';
  const date = (d: string) => format.dateTime(new Date(d), { dateStyle: 'medium' });

  return (
    <>
      <PageHeader
        title={item.title}
        actions={
          item.programs?.program_type !== 'real' ? (
            <SyntheticMarker label={s('synthetic')} />
          ) : undefined
        }
      />
      <div className="flex max-w-[720px] flex-col gap-6 px-4 py-6 md:px-8">
        <p className="flex flex-wrap items-center gap-2 text-body">
          <Badge tone={TONE[item.status] ?? 'neutral'}>{t(`statuses.${item.status}`)}</Badge>
          {item.kind === 'retained_sample' && <Badge tone="warn">{t('retainedSample')}</Badge>}
          <span className="text-ink-muted">
            {t('program', { code: item.programs?.code ?? '' })}
            {item.runs ? ` · ${item.runs.code}` : ''}
            {item.samples ? ` · ${item.samples.code}` : ''}
          </span>
        </p>
        {item.instructions && <p className="whitespace-pre-line text-body">{item.instructions}</p>}
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-dense">
          <dt className="text-ink-muted">{t('due')}</dt>
          <dd>{item.due_date ? date(item.due_date) : t('noDueDate')}</dd>
          <dt className="text-ink-muted">{t('proof')}</dt>
          <dd>
            {!item.requires_proof ? (
              t('noProofNeeded')
            ) : item.proof_received_at ? (
              <Link
                prefetch={false}
                href={`/checklist/${item.id}/proof`}
                className="text-accent underline"
              >
                {item.proof_file_name ?? t('proof')}
              </Link>
            ) : (
              t('proofMissing')
            )}
          </dd>
          {item.completed_at && (
            <>
              <dt className="text-ink-muted">{t('closed')}</dt>
              <dd>
                {date(item.completed_at)}
                {item.note ? ` · ${item.note}` : ''}
              </dd>
            </>
          )}
        </dl>

        {maker && open && (
          <section aria-labelledby="do" className="flex flex-col gap-4">
            <h2 id="do" className="text-title font-semibold">
              {t('doTitle')}
            </h2>
            {item.requires_proof && <ProofUpload itemId={item.id} />}
            {(!item.requires_proof || item.proof_received_at) && (
              <ActionForm
                action={completeChecklistItem}
                submitLabel={t('markDone')}
                variant="primary"
                size="operator"
              >
                <Hidden values={{ itemId: item.id }} />
                <TextInput label={t('noteLabel')} name="note" maxLength={2000} />
              </ActionForm>
            )}
          </section>
        )}

        {designer && open && (
          <section aria-labelledby="close" className="flex flex-col gap-3">
            <h2 id="close" className="text-title font-semibold">
              {t('closeTitle')}
            </h2>
            <ActionForm action={closeChecklistItem} submitLabel={t('markNotApplicable')}>
              <Hidden values={{ itemId: item.id }} />
              <TextInput label={t('reason')} name="reason" required maxLength={2000} />
            </ActionForm>
          </section>
        )}
      </div>
    </>
  );
}
