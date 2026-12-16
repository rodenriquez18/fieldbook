import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Check, Hidden, Select, TextArea, TextInput } from '@/components/design/inputs';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { requireActiveUser } from '@/lib/auth/session';
import {
  assignSplit,
  createDatasetRelease,
  lockSplit,
  setSplitPolicy,
} from '@/lib/releases/actions';
import { RELEASE_PARTS } from '@fieldbook/domain';
import { createClient } from '@/lib/supabase/server';
import { canDesign, datafieldRoles } from '@/lib/work/staff';

const USES = [
  'ai_training',
  'evaluation',
  'redistribution',
  'publication',
  'sublicensing',
] as const;
const LEVELS = ['sample', 'run', 'condition', 'manufacturer', 'program'] as const;

/**
 * Dataset Studio for one program (spec: Dataset Studio): the training / held-out split, owned by the
 * expert and locked before any release uses it, and new releases with their scope, uses and buyer.
 */
export default async function DatasetStudioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser();
  const roles = datafieldRoles(user);
  const expert = user.memberships.some((m) => m.roles.includes('expert_reviewer'));
  const designer = canDesign(roles);
  const admin = roles.includes('admin');
  if (!designer && !expert) notFound();
  const t = await getTranslations('Dataset');
  const supabase = await createClient();
  const [
    { data: program },
    { data: policy },
    { data: samples },
    { data: assignments },
    { data: releases },
  ] = await Promise.all([
    supabase.from('programs').select('id, code, name, program_type').eq('id', id).maybeSingle(),
    supabase
      .from('split_policies')
      .select('grouping_level, rationale, locked_at')
      .eq('program_id', id)
      .maybeSingle(),
    supabase
      .from('samples')
      .select('id, code, status, runs!inner ( code, program_id, quality_status )')
      .eq('runs.program_id', id)
      .order('code'),
    supabase.from('split_assignments').select('sample_id, side').eq('program_id', id),
    supabase
      .from('dataset_releases')
      .select('id, version, status, intended_uses, buyer, compromised_label')
      .eq('program_id', id)
      .order('created_at', { ascending: false }),
  ]);
  if (!program) notFound();
  const sideOf = new Map((assignments ?? []).map((a) => [a.sample_id, a.side]));
  const locked = Boolean(policy?.locked_at);
  const real = program.program_type === 'real';

  return (
    <>
      <PageHeader title={t('title', { code: program.code })} />
      <div className="flex max-w-[1200px] flex-col gap-8 px-4 py-6 md:px-8">
        <p className="text-dense text-ink-muted">{t('intro')}</p>

        <section aria-labelledby="split" className="flex flex-col gap-3">
          <h2 id="split" className="text-title font-semibold">
            {t('splitTitle')}
          </h2>
          <p className="text-dense text-ink-muted">{t('splitHelp')}</p>
          {policy ? (
            <p className="text-body">
              {t('level', { level: t(`levels.${policy.grouping_level}`) })} · {policy.rationale}{' '}
              <Badge tone={locked ? 'ok' : 'warn'}>{locked ? t('locked') : t('notLocked')}</Badge>
            </p>
          ) : (
            <p className="text-body text-ink-muted">{t('noPolicy')}</p>
          )}
          {expert && !locked && (
            <>
              <ActionForm action={setSplitPolicy} submitLabel={t('setLevel')}>
                <Hidden values={{ programId: id }} />
                <div className="grid gap-3 md:grid-cols-2">
                  <Select
                    label={t('groupingLevel')}
                    name="level"
                    defaultValue={policy?.grouping_level ?? 'sample'}
                    options={LEVELS.map((l) => ({ value: l, label: t(`levels.${l}`) }))}
                  />
                  <TextInput
                    label={t('rationale')}
                    name="rationale"
                    defaultValue={policy?.rationale ?? ''}
                    required
                  />
                </div>
              </ActionForm>
              {policy && (samples ?? []).length > 0 && (
                <ActionForm action={assignSplit} submitLabel={t('saveSplit')}>
                  <Hidden values={{ programId: id }} />
                  <div className="grid gap-3 md:grid-cols-3">
                    {(samples ?? []).map((s) => (
                      <Select
                        key={s.id}
                        label={s.code}
                        name={`side:${s.id}`}
                        defaultValue={sideOf.get(s.id) ?? ''}
                        options={[
                          { value: '', label: t('unassigned') },
                          { value: 'training', label: t('sides.training') },
                          { value: 'held_out', label: t('sides.held_out') },
                        ]}
                      />
                    ))}
                  </div>
                </ActionForm>
              )}
              {policy && (
                <ActionForm action={lockSplit} submitLabel={t('lock')}>
                  <Hidden values={{ programId: id }} />
                  <p className="text-dense text-ink-muted">{t('lockHelp')}</p>
                </ActionForm>
              )}
            </>
          )}
          {(locked || !expert) && (assignments ?? []).length > 0 && (
            <ul className="grid gap-1 text-dense md:grid-cols-3">
              {(samples ?? []).map((s) => (
                <li key={s.id}>
                  <span className="font-mono">{s.code}</span> ·{' '}
                  {sideOf.get(s.id)
                    ? t(`sides.${sideOf.get(s.id) ?? 'training'}`)
                    : t('unassigned')}
                </li>
              ))}
            </ul>
          )}
        </section>

        {designer && (
          <section aria-labelledby="new-release" className="flex flex-col gap-3">
            <h2 id="new-release" className="text-title font-semibold">
              {t('newRelease')}
            </h2>
            <p className="text-dense text-ink-muted">
              {real ? t('newReleaseHelp') : t('syntheticHelp')}
            </p>
            <ActionForm action={createDatasetRelease} submitLabel={t('build')} goTo="/releases/:id">
              <Hidden values={{ programId: id }} />
              <div className="grid gap-3 md:grid-cols-3">
                <TextInput label={t('version')} name="version" placeholder="1.0" required />
                {real && <TextInput label={t('buyer')} name="buyer" />}
                {real && <TextInput label={t('license')} name="license" />}
              </div>
              {real && (
                <fieldset className="flex flex-col gap-1">
                  <legend className="text-dense font-medium">{t('uses')}</legend>
                  <div className="flex flex-wrap gap-x-6">
                    {USES.map((u) => (
                      <Check key={u} name="uses" value={u} label={t(`use.${u}`)} />
                    ))}
                  </div>
                </fieldset>
              )}
              <fieldset className="flex flex-col gap-1">
                <legend className="text-dense font-medium">{t('contents')}</legend>
                <input type="hidden" name="parts_chosen" value="true" />
                <div className="flex flex-wrap gap-x-6">
                  <Check label={t('part.outcome')} checked disabled readOnly />
                  {RELEASE_PARTS.map((part) => (
                    <Check
                      key={part}
                      name="parts"
                      value={part}
                      label={t(`part.${part}`)}
                      defaultChecked
                    />
                  ))}
                </div>
              </fieldset>
              <div className="flex flex-wrap gap-x-6">
                <Check name="include_partial" value="true" label={t('includePartial')} />
              </div>
              {real && admin && <TextArea label={t('exception')} name="held_out_exception" />}
            </ActionForm>
          </section>
        )}

        <section aria-labelledby="releases" className="flex flex-col gap-3">
          <h2 id="releases" className="text-title font-semibold">
            {t('releases')}
          </h2>
          {(releases ?? []).length === 0 ? (
            <p className="text-body text-ink-muted">{t('noReleases')}</p>
          ) : (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(releases ?? []).map((r) => (
                <li key={r.id}>
                  <Link
                    prefetch={false}
                    href={`/releases/${r.id}`}
                    className="flex min-h-12 flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-surface-sunken"
                  >
                    <span className="text-body">
                      {t('releaseLine', { version: r.version })}
                      {r.buyer && ` · ${r.buyer}`}
                      {r.intended_uses.length > 0 &&
                        ` · ${r.intended_uses.map((u) => t(`use.${u}`)).join(', ')}`}
                    </span>
                    <span className="flex gap-2">
                      {r.compromised_label && <Badge tone="bad">{t('compromised')}</Badge>}
                      <Badge tone="neutral">{t(`statuses.${r.status}`)}</Badge>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
