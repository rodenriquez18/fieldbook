import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { createClient } from '@/lib/supabase/server';
import { EnrolForm, VerifyForm } from './mfa-forms';

/**
 * Second factor for admins and payment approvers (spec: invite-only access, rule 4). Outside the
 * (app) layout on purpose: that layout sends these users here until the session is aal2.
 */
export default async function MfaPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/sign-in');

  const [{ data: aal }, { data: factors }] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.auth.mfa.listFactors(),
  ]);
  if (aal?.currentLevel === 'aal2') redirect('/today');

  const verified = factors?.totp.find((f) => f.status === 'verified');
  const t = await getTranslations('Mfa');

  return (
    <main className="mx-auto flex min-h-dvh max-w-[420px] flex-col justify-center gap-6 px-4 py-10">
      <div className="flex flex-col gap-1">
        <p className="text-dense font-medium text-ink-muted">Fieldbook</p>
        <h1 className="text-page font-semibold">{verified ? t('verifyTitle') : t('enrolTitle')}</h1>
        <p className="text-dense text-ink-muted">{verified ? t('verifyIntro') : t('enrolIntro')}</p>
      </div>
      {verified ? <VerifyForm factorId={verified.id} /> : <EnrolForm />}
    </main>
  );
}
