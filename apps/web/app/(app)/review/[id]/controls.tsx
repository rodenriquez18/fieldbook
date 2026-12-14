import { getFormatter, getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, Select, TextArea, TextInput } from '@/components/design/inputs';
import { Badge } from '@/components/ui/badge';
import type { Tone } from '@/lib/status';
import {
  closeAudit,
  decideDispute,
  openAudit,
  requestEvidence,
  requestRandomEvidence,
} from '@/lib/work/review-actions';

export interface RevisionRow {
  id: string;
  old_value: { value?: unknown; unit?: string };
  new_value: { value?: unknown; unit?: string };
  reason: string;
  created_at: string;
  variables: { name: string } | null;
}
export interface RequestRow {
  id: string;
  code: string;
  status: 'requested' | 'answered' | 'expired';
  requested_at: string;
  due_at: string;
  samples: { code: string } | null;
}
export interface AuditRow {
  id: string;
  kind: 'video_call' | 'site_visit' | 'retained_sample' | 'document_check';
  reason: string;
  status: 'open' | 'passed' | 'failed';
  opened_at: string;
  result_note: string;
}
export interface DisputeRow {
  id: string;
  reason: string;
  status: 'open' | 'upheld' | 'rejected';
  opened_at: string;
  decision_note: string;
}

const REQUEST_TONE: Record<RequestRow['status'], Tone> = {
  requested: 'info',
  answered: 'ok',
  expired: 'bad',
};
const AUDIT_TONE: Record<AuditRow['status'], Tone> = { open: 'warn', passed: 'ok', failed: 'bad' };

/** "105 µm", "yes", "Blistered": one recorded value for the revision history. */
export function revisionValue(v: { value?: unknown; unit?: string }): string {
  const value =
    typeof v.value === 'boolean'
      ? v.value
        ? 'yes'
        : 'no'
      : JSON.stringify(v.value ?? '').replace(/^"|"$/g, '');
  return v.unit ? `${value} ${v.unit}` : value;
}

/** Corrections made to this run: old and new value, why and when (QA-024). */
export async function RevisionHistory({ revisions }: { revisions: readonly RevisionRow[] }) {
  const t = await getTranslations('Work.review.controls');
  const format = await getFormatter();
  if (revisions.length === 0) return null;
  return (
    <section aria-labelledby="corrections" className="flex flex-col gap-3">
      <h2 id="corrections" className="text-title font-semibold">
        {t('corrections')}
      </h2>
      <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
        {revisions.map((r) => (
          <li key={r.id} className="flex flex-col gap-1 px-4 py-3 text-body">
            <span>
              {t('correctionLine', {
                variable: r.variables?.name ?? '',
                old: revisionValue(r.old_value),
                new: revisionValue(r.new_value),
              })}
            </span>
            <span className="text-dense text-ink-muted">
              {r.reason} ·{' '}
              {format.dateTime(new Date(r.created_at), { dateStyle: 'medium', timeStyle: 'short' })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Live-photo requests, audits and the dispute, for Datafield reviewers (spec: Detection and audit
 * controls; Disputes).
 */
export async function ReviewControls({
  runId,
  programId,
  samples,
  requests,
  audits,
  dispute,
}: {
  runId: string;
  programId: string;
  samples: readonly { id: string; code: string; status: string }[];
  requests: readonly RequestRow[];
  audits: readonly AuditRow[];
  dispute: DisputeRow | null;
}) {
  const t = await getTranslations('Work.review.controls');
  const format = await getFormatter();
  const when = (d: string) =>
    format.dateTime(new Date(d), { dateStyle: 'medium', timeStyle: 'short' });
  const active = samples.filter((s) => s.status === 'active');
  return (
    <>
      {dispute && (
        <section aria-labelledby="dispute" className="flex flex-col gap-3">
          <h2 id="dispute" className="text-title font-semibold">
            {t('dispute')}
          </h2>
          <p className="text-body">
            <Badge
              tone={
                dispute.status === 'open' ? 'warn' : dispute.status === 'upheld' ? 'ok' : 'neutral'
              }
            >
              {t(`disputeStatus.${dispute.status}`)}
            </Badge>{' '}
            {dispute.reason}
          </p>
          {dispute.decision_note && (
            <p className="text-dense text-ink-muted">{dispute.decision_note}</p>
          )}
          {dispute.status === 'open' && (
            <ActionForm action={decideDispute} submitLabel={t('decideDispute')}>
              <Hidden values={{ disputeId: dispute.id, runId }} />
              <p className="text-dense text-ink-muted">{t('disputeHelp')}</p>
              <Select
                label={t('disputeDecision')}
                name="decision"
                defaultValue="uphold"
                options={[
                  { value: 'uphold', label: t('uphold') },
                  { value: 'reject', label: t('reject') },
                ]}
              />
              <TextArea label={t('decisionNote')} name="note" required />
            </ActionForm>
          )}
        </section>
      )}

      <section aria-labelledby="live-photos" className="flex flex-col gap-3">
        <h2 id="live-photos" className="text-title font-semibold">
          {t('livePhotos')}
        </h2>
        <p className="text-dense text-ink-muted">{t('livePhotosHelp')}</p>
        {requests.length > 0 && (
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {requests.map((q) => (
              <li
                key={q.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                <span className="flex flex-col">
                  <span className="text-body">
                    <span className="font-mono">{q.samples?.code}</span> ·{' '}
                    {t('code', { code: q.code })}
                  </span>
                  <span className="text-dense text-ink-muted">
                    {t('requestedDue', { requested: when(q.requested_at), due: when(q.due_at) })}
                  </span>
                </span>
                <Badge tone={REQUEST_TONE[q.status]}>{t(`requestStatus.${q.status}`)}</Badge>
              </li>
            ))}
          </ul>
        )}
        {active.length > 0 && (
          <div className="grid gap-4 md:grid-cols-2">
            <ActionForm action={requestEvidence} submitLabel={t('request')} reset>
              <Hidden values={{ runId }} />
              <Select
                label={t('sample')}
                name="sampleId"
                options={active.map((s) => ({ value: s.id, label: s.code }))}
              />
              <TextInput
                label={t('hours')}
                name="hours"
                type="number"
                min={1}
                max={168}
                defaultValue="24"
              />
            </ActionForm>
            <ActionForm action={requestRandomEvidence} submitLabel={t('requestRandom')} reset>
              <Hidden values={{ runId, programId }} />
              <TextInput
                label={t('randomCount')}
                name="count"
                type="number"
                min={1}
                max={50}
                defaultValue="3"
              />
              <TextInput
                label={t('randomHours')}
                name="hours"
                type="number"
                min={1}
                max={168}
                defaultValue="24"
              />
            </ActionForm>
          </div>
        )}
      </section>

      <section aria-labelledby="audits" className="flex flex-col gap-3">
        <h2 id="audits" className="text-title font-semibold">
          {t('audits')}
        </h2>
        <p className="text-dense text-ink-muted">{t('auditsHelp')}</p>
        {audits.length > 0 && (
          <ul className="flex flex-col gap-3">
            {audits.map((a) => (
              <li
                key={a.id}
                className="flex flex-col gap-2 rounded-md border border-rule bg-surface p-4"
              >
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-body">
                    {t(`auditKind.${a.kind}`)} · {a.reason}
                  </span>
                  <Badge tone={AUDIT_TONE[a.status]}>{t(`auditStatus.${a.status}`)}</Badge>
                </span>
                <span className="text-dense text-ink-muted">{when(a.opened_at)}</span>
                {a.result_note && <span className="text-dense">{a.result_note}</span>}
                {a.status === 'open' && (
                  <ActionForm action={closeAudit} submitLabel={t('closeAudit')}>
                    <Hidden values={{ auditId: a.id, runId }} />
                    <Select
                      label={t('auditResult')}
                      name="result"
                      defaultValue="passed"
                      options={[
                        { value: 'passed', label: t('auditStatus.passed') },
                        { value: 'failed', label: t('auditStatus.failed') },
                      ]}
                    />
                    <TextArea label={t('auditFindings')} name="note" required />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        )}
        <ActionForm action={openAudit} submitLabel={t('openAudit')} reset>
          <Hidden values={{ runId }} />
          <div className="grid gap-3 md:grid-cols-2">
            <Select
              label={t('auditType')}
              name="kind"
              options={(
                ['video_call', 'site_visit', 'retained_sample', 'document_check'] as const
              ).map((k) => ({
                value: k,
                label: t(`auditKind.${k}`),
              }))}
            />
            <TextInput label={t('auditReason')} name="reason" required />
          </div>
        </ActionForm>
      </section>
    </>
  );
}
