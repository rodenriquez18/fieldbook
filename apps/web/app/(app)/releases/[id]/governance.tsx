import { getFormatter, getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, Select, TextArea } from '@/components/design/inputs';
import { Badge } from '@/components/ui/badge';
import {
  acknowledgeNotice,
  decideCorrection,
  redactReleaseField,
  requestRebuild,
  signRelease,
} from '@/lib/releases/actions';
import { createClient } from '@/lib/supabase/server';

interface Check {
  check: string;
  passed: boolean;
  detail: string;
}

/**
 * Before and after release (spec: Dataset Studio): intended uses and buyer, the automatic checks,
 * the scientific sign-off and data rights review, the rebuild check, deliveries, and correction
 * cases with each buyer's acknowledgement.
 */
export async function ReleaseGovernance({
  releaseId,
  canDesign,
  isExpert,
  isAdmin,
}: {
  releaseId: string;
  canDesign: boolean;
  isExpert: boolean;
  isAdmin: boolean;
}) {
  const t = await getTranslations('Dataset');
  const format = await getFormatter();
  const supabase = await createClient();
  const [
    { data: r },
    { data: signoffs },
    { data: deliveries },
    { data: cases },
    { data: samples },
    { data: redactions },
    { data: redactable },
  ] = await Promise.all([
    supabase
      .from('dataset_releases')
      .select(
        'id, status, generator_version, release_kind, intended_uses, buyer, license, compromised_label, held_out_exception, checks, rebuild_checked_at, rebuild_matches, source_path, state_note',
      )
      .eq('id', releaseId)
      .single(),
    supabase.from('release_signoffs').select('kind, note, signed_at').eq('release_id', releaseId),
    supabase
      .from('release_deliveries')
      .select('id, buyer, license, delivered_at')
      .eq('release_id', releaseId),
    supabase
      .from('correction_cases')
      .select(
        'id, reason, decision, decision_note, opened_at, runs ( code ), correction_notices ( delivery_id, acknowledged_at )',
      )
      .eq('release_id', releaseId)
      .order('opened_at'),
    supabase
      .from('release_samples')
      .select('included, side, reason, samples ( code )')
      .eq('release_id', releaseId),
    supabase
      .from('release_redactions')
      .select('id, target, key, action, reason, created_at')
      .eq('release_id', releaseId)
      .order('created_at'),
    supabase.rpc('release_redactable', { p_release: releaseId }),
  ]);
  if (!r) return null;
  const when = (d: string) =>
    format.dateTime(new Date(d), { dateStyle: 'medium', timeStyle: 'short' });
  const checks = (r.checks ?? []) as unknown as Check[];
  const signed = new Map((signoffs ?? []).map((s) => [s.kind, s]));
  const commercial = r.release_kind === 'commercial';
  const leftOut = (samples ?? []).filter((x) => !x.included);

  return (
    <>
      <section aria-labelledby="use" className="flex flex-col gap-2">
        <h2 id="use" className="text-title font-semibold">
          {t('useTitle')}
        </h2>
        <p className="text-body">
          {r.intended_uses.length
            ? r.intended_uses.map((u) => t(`use.${u}`)).join(', ')
            : t('noUses')}
          {r.buyer && ` · ${t('buyerIs', { buyer: r.buyer })}`}
          {r.license && ` · ${t('licenseIs', { license: r.license })}`}
        </p>
        {r.compromised_label && <p className="text-dense text-bad">{t('compromisedHelp')}</p>}
        {r.held_out_exception && (
          <p className="text-dense text-warn">
            {t('exceptionShown', { reason: r.held_out_exception })}
          </p>
        )}
        {leftOut.length > 0 && (
          <ul className="text-dense text-ink-muted">
            {leftOut.map((x) => (
              <li key={x.samples?.code}>
                <span className="font-mono">{x.samples?.code}</span> · {x.reason}
              </li>
            ))}
          </ul>
        )}
      </section>

      {checks.length > 0 && (
        <section aria-labelledby="checks" className="flex flex-col gap-2">
          <h2 id="checks" className="text-title font-semibold">
            {t('checksTitle')}
          </h2>
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {checks.map((c) => (
              <li
                key={c.check}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-body"
              >
                <span>
                  {t(`check.${c.check}`)}{' '}
                  <span className="text-dense text-ink-muted">· {c.detail}</span>
                </span>
                <Badge tone={c.passed ? 'ok' : 'bad'}>{c.passed ? t('passed') : t('failed')}</Badge>
              </li>
            ))}
          </ul>
        </section>
      )}

      {commercial && (
        <section aria-labelledby="redactions" className="flex flex-col gap-3">
          <h2 id="redactions" className="text-title font-semibold">
            {t('redact.title')}
          </h2>
          <p className="text-dense text-ink-muted">{t('redact.help')}</p>
          {(redactions ?? []).length > 0 ? (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(redactions ?? []).map((x) => (
                <li key={x.id} className="flex flex-col gap-1 px-4 py-3">
                  <span className="flex flex-wrap items-center justify-between gap-2 text-body">
                    <span>
                      {t(`redact.target.${x.target as 'variable' | 'ingredient'}`)}{' '}
                      <span className="font-mono">{x.key}</span>
                    </span>
                    <Badge tone="info">{t(`redact.action.${x.action as 'remove' | 'code'}`)}</Badge>
                  </span>
                  <span className="text-dense text-ink-muted">
                    {x.reason} · {when(x.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-body text-ink-muted">{t('redact.none')}</p>
          )}
          {isAdmin &&
            r.status === 'built' &&
            r.generator_version === 'fieldbook-release/2' &&
            signed.size === 0 &&
            (redactable ?? []).length > 0 && (
              <ActionForm action={redactReleaseField} submitLabel={t('redact.submit')} reset>
                <Hidden values={{ releaseId }} />
                <div className="grid gap-3 md:grid-cols-2">
                  <Select
                    label={t('redact.field')}
                    className="min-w-0"
                    name="field"
                    options={(redactable ?? [])
                      .filter(
                        (f) =>
                          !(redactions ?? []).some((x) => x.target === f.target && x.key === f.key),
                      )
                      .map((f) => ({
                        value: `${f.target}:${f.key}`,
                        label: `${t(`redact.target.${f.target as 'variable' | 'ingredient'}`)}: ${f.name} (${f.key})`,
                      }))}
                  />
                  <Select
                    label={t('redact.how')}
                    className="min-w-0"
                    name="action"
                    options={[
                      { value: 'remove', label: t('redact.action.remove') },
                      { value: 'code', label: t('redact.action.code') },
                    ]}
                  />
                </div>
                <TextArea label={t('redact.reason')} name="reason" required />
              </ActionForm>
            )}
          {isAdmin && signed.size > 0 && r.status === 'built' && (
            <p className="text-dense text-ink-muted">{t('redact.afterSignoff')}</p>
          )}
        </section>
      )}

      {commercial && (
        <section aria-labelledby="signoffs" className="flex flex-col gap-3">
          <h2 id="signoffs" className="text-title font-semibold">
            {t('signoffsTitle')}
          </h2>
          <p className="text-dense text-ink-muted">{t('signoffsHelp')}</p>
          {(['scientific', 'data_rights'] as const).map((kind) => {
            const s = signed.get(kind);
            const allowed = kind === 'scientific' ? isExpert : isAdmin;
            return (
              <div
                key={kind}
                className="flex flex-col gap-2 rounded-md border border-rule bg-surface p-4"
              >
                <span className="flex flex-wrap items-center justify-between gap-2 text-body">
                  {t(`signoff.${kind}`)}
                  <Badge tone={s ? 'ok' : 'warn'}>{s ? t('signed') : t('waiting')}</Badge>
                </span>
                {s && (
                  <span className="text-dense text-ink-muted">
                    {s.note} · {when(s.signed_at)}
                  </span>
                )}
                {!s && allowed && r.status === 'built' && (
                  <ActionForm action={signRelease} submitLabel={t(`sign.${kind}`)}>
                    <Hidden values={{ releaseId, kind }} />
                    <TextArea label={t(`signNote.${kind}`)} name="note" required />
                  </ActionForm>
                )}
              </div>
            );
          })}
        </section>
      )}

      {r.source_path && (
        <section aria-labelledby="rebuild" className="flex flex-col gap-2">
          <h2 id="rebuild" className="text-title font-semibold">
            {t('rebuildTitle')}
          </h2>
          <p className="text-dense text-ink-muted">
            {r.rebuild_checked_at
              ? r.rebuild_matches
                ? t('rebuildMatches', { time: when(r.rebuild_checked_at) })
                : t('rebuildDiffers', { time: when(r.rebuild_checked_at) })
              : t('rebuildHelp')}
          </p>
          {canDesign && (
            <ActionForm action={requestRebuild} submitLabel={t('verifyRebuild')}>
              <Hidden values={{ releaseId }} />
            </ActionForm>
          )}
        </section>
      )}

      {(deliveries ?? []).length > 0 && (
        <section aria-labelledby="deliveries" className="flex flex-col gap-2">
          <h2 id="deliveries" className="text-title font-semibold">
            {t('deliveriesTitle')}
          </h2>
          <ul className="text-body">
            {(deliveries ?? []).map((d) => (
              <li key={d.id}>
                {d.buyer} · {d.license} · {when(d.delivered_at)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(cases ?? []).length > 0 && (
        <section aria-labelledby="corrections" className="flex flex-col gap-3">
          <h2 id="corrections" className="text-title font-semibold">
            {t('casesTitle')}
          </h2>
          {r.state_note && <p className="text-dense text-ink-muted">{r.state_note}</p>}
          <ul className="flex flex-col gap-3">
            {(cases ?? []).map((c) => (
              <li
                key={c.id}
                className="flex flex-col gap-2 rounded-md border border-rule bg-surface p-4"
              >
                <span className="flex flex-wrap items-center justify-between gap-2 text-body">
                  {t('caseLine', { run: c.runs?.code ?? '', reason: c.reason })}
                  <Badge tone={c.decision ? 'neutral' : 'bad'}>
                    {c.decision ? t(`decisions.${c.decision}`) : t('caseOpen')}
                  </Badge>
                </span>
                {!c.decision && canDesign && (
                  <ActionForm action={decideCorrection} submitLabel={t('decide')}>
                    <Hidden values={{ caseId: c.id, releaseId }} />
                    <Select
                      label={t('decision')}
                      name="decision"
                      defaultValue="supersede"
                      options={(['supersede', 'withdraw', 'recall'] as const).map((d) => ({
                        value: d,
                        label: t(`decisions.${d}`),
                      }))}
                    />
                    <TextArea label={t('impact')} name="note" required />
                  </ActionForm>
                )}
                {c.correction_notices.map((n) => {
                  const d = (deliveries ?? []).find((x) => x.id === n.delivery_id);
                  return (
                    <div key={n.delivery_id} className="flex flex-col gap-1 text-dense">
                      <span>
                        {t('noticeTo', { buyer: d?.buyer ?? '' })} ·{' '}
                        {n.acknowledged_at
                          ? t('acknowledged', { time: when(n.acknowledged_at) })
                          : t('awaitingAck')}
                      </span>
                      {!n.acknowledged_at && canDesign && (
                        <ActionForm action={acknowledgeNotice} submitLabel={t('recordAck')}>
                          <Hidden values={{ caseId: c.id, deliveryId: n.delivery_id, releaseId }} />
                          <TextArea
                            label={t('ackNote', { buyer: d?.buyer ?? '' })}
                            name="note"
                            required
                          />
                        </ActionForm>
                      )}
                    </div>
                  );
                })}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
