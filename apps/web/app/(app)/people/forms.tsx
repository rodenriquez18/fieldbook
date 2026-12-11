'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import type { Role } from '@fieldbook/domain';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import {
  cancelInvite,
  createOrganization,
  resendInvite,
  type InviteActionState,
  inviteMember,
  type InviteFormState,
  type OrgFormState,
} from '@/lib/invites/actions';

export function InviteForm({
  organizationId,
  roles,
}: {
  organizationId: string;
  roles: readonly Role[];
}) {
  const t = useTranslations('People');
  const r = useTranslations('Roles');
  const [state, action, pending] = useActionState<InviteFormState, FormData>(inviteMember, {
    status: 'idle',
  });
  return (
    <form action={action} className="flex max-w-[720px] flex-col gap-4">
      <input type="hidden" name="organizationId" value={organizationId} />
      <Field
        label={t('email')}
        name="email"
        type="email"
        autoComplete="off"
        required
        error={state.status === 'invalid' ? t('invalid') : undefined}
      />
      <fieldset className="flex flex-col gap-2">
        <legend className="text-dense font-medium text-ink">{t('role')}</legend>
        {roles.map((role, i) => (
          <label key={role} className="flex min-h-11 items-center gap-3 text-body">
            <input
              type="radio"
              name="role"
              value={role}
              defaultChecked={i === roles.length - 1}
              className="size-5 accent-accent"
            />
            {r(role)}
          </label>
        ))}
      </fieldset>
      {state.status !== 'idle' && state.status !== 'invalid' && (
        <p
          role="status"
          className={state.status === 'sent' ? 'text-dense text-ok' : 'text-dense text-bad'}
        >
          {t(`result.${state.status}`, { email: state.email ?? '' })}
        </p>
      )}
      <Button type="submit" disabled={pending} className="self-start">
        {t('sendInvite')}
      </Button>
    </form>
  );
}

export function NewOrganizationForm() {
  const t = useTranslations('People');
  const [state, action, pending] = useActionState<OrgFormState, FormData>(createOrganization, {
    status: 'idle',
  });
  return (
    <form action={action} className="grid max-w-[720px] gap-4 md:grid-cols-2">
      <Field label={t('orgName')} name="name" required />
      <Field
        label={t('orgCode')}
        name="code"
        required
        help={t('orgCodeHelp')}
        className="font-mono"
      />
      <Field
        label={t('timeZone')}
        name="timeZone"
        required
        defaultValue="Asia/Manila"
        help={t('timeZoneHelp')}
      />
      <input type="hidden" name="kind" value="manufacturer" />
      <div className="flex flex-col justify-end gap-2 md:col-span-2">
        {state.status !== 'idle' && (
          <p
            role="status"
            className={state.status === 'created' ? 'text-dense text-ok' : 'text-dense text-bad'}
          >
            {t(`orgResult.${state.status}`)}
          </p>
        )}
        <Button type="submit" variant="secondary" disabled={pending} className="self-start">
          {t('createOrg')}
        </Button>
      </div>
    </form>
  );
}

/**
 * Re-send and Cancel for one invite. Each click shows that it is working, then refreshes the list
 * (Cancel turns the row "Cancelled"), and says so if the database refused.
 */
export function InviteActions({ inviteId, email }: { inviteId: string; email: string }) {
  const t = useTranslations('People');
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<'resend' | 'cancel' | null>(null);
  const [result, setResult] = useState<InviteActionState['status'] | null>(null);
  const run = (which: 'resend' | 'cancel') => {
    const fd = new FormData();
    fd.set('inviteId', inviteId);
    fd.set('email', email);
    setBusy(which);
    start(async () => {
      const r = await (which === 'resend' ? resendInvite(fd) : cancelInvite(fd));
      setResult(which === 'resend' || r.status !== 'done' ? r.status : null);
      setBusy(null);
      // On failure keep this row (and its message) as it is; the message says to refresh.
      if (r.status !== 'error') router.refresh();
    });
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        size="dense"
        variant="secondary"
        disabled={pending}
        onClick={() => run('resend')}
      >
        {busy === 'resend' ? t('resending') : t('resend')}
      </Button>
      <Button
        type="button"
        size="dense"
        variant="tertiary"
        disabled={pending}
        onClick={() => run('cancel')}
      >
        {busy === 'cancel' ? t('cancelling') : t('cancel')}
      </Button>
      {result && !pending && (
        <p
          role={result === 'done' ? 'status' : 'alert'}
          className={result === 'done' ? 'text-dense text-ok' : 'text-dense text-bad'}
        >
          {result === 'done'
            ? t('resent')
            : result === 'email-failed'
              ? t('resendEmailFailed')
              : t('actionFailed')}
        </p>
      )}
    </div>
  );
}
