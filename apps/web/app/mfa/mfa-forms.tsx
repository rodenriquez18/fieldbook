'use client';

import { useActionState, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import {
  startEnrolment,
  verifyCode,
  type EnrolState,
  type VerifyState,
} from '@/lib/auth/mfa-actions';

function CodeForm({ factorId }: { factorId: string }) {
  const t = useTranslations('Mfa');
  const [state, action, pending] = useActionState<VerifyState, FormData>(verifyCode, {
    status: 'idle',
  });
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="factorId" value={factorId} />
      <Field
        label={t('code')}
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        required
        help={t('codeHelp')}
        error={
          state.status === 'wrong-code'
            ? t('wrongCode')
            : state.status === 'error'
              ? t('error')
              : undefined
        }
      />
      <Button type="submit" block disabled={pending}>
        {t('verify')}
      </Button>
    </form>
  );
}

export function VerifyForm({ factorId }: { factorId: string }) {
  return <CodeForm factorId={factorId} />;
}

export function EnrolForm() {
  const t = useTranslations('Mfa');
  const [state, setState] = useState<EnrolState>({ status: 'idle' });
  const [pending, start] = useTransition();

  if (state.status !== 'enrolling') {
    return (
      <div className="flex flex-col gap-3">
        {state.status === 'error' && (
          <p role="alert" className="text-dense text-bad">
            {t('error')}
          </p>
        )}
        <Button
          block
          disabled={pending}
          onClick={() => start(async () => setState(await startEnrolment()))}
        >
          {t('setUp')}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-dense text-ink-muted">
        <li>{t('step1')}</li>
        <li>{t('step2')}</li>
        <li>{t('step3')}</li>
      </ol>
      {/* eslint-disable-next-line @next/next/no-img-element -- Supabase returns an SVG data URI */}
      <img
        src={state.qrCode}
        alt={t('qrAlt')}
        width={192}
        height={192}
        className="rounded-sm border border-rule bg-surface p-2"
      />
      <div className="flex flex-col gap-1">
        <p className="text-dense font-medium text-ink">{t('setupKey')}</p>
        <p data-testid="totp-secret" className="font-mono text-dense break-all text-ink">
          {state.secret}
        </p>
      </div>
      <CodeForm factorId={state.factorId} />
    </div>
  );
}
