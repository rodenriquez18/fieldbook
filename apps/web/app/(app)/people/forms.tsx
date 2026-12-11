'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import type { Role } from '@fieldbook/domain';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import {
  createOrganization,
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
