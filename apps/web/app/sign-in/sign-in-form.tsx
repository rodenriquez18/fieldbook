'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { requestSignInLink, type SignInState } from '@/lib/auth/actions';

export function SignInForm({ next }: { next: string }) {
  const t = useTranslations('SignIn');
  const [state, action, pending] = useActionState<SignInState, FormData>(requestSignInLink, {
    status: 'idle',
  });

  if (state.status === 'sent') {
    return (
      <div
        role="status"
        className="flex flex-col gap-2 rounded-md border border-rule bg-surface p-4"
      >
        <p className="text-body font-medium">{t('sentTitle')}</p>
        <p className="text-dense text-ink-muted">{t('sentBody', { email: state.email ?? '' })}</p>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      <Field
        label={t('email')}
        name="email"
        type="email"
        autoComplete="email"
        inputMode="email"
        required
        error={state.status === 'invalid' ? t('invalidEmail') : undefined}
      />
      {state.status === 'error' && (
        <p role="alert" className="text-dense text-bad">
          {t('error')}
        </p>
      )}
      <Button type="submit" block disabled={pending}>
        {pending ? t('sending') : t('submit')}
      </Button>
    </form>
  );
}
