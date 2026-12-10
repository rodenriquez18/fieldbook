import { getTranslations } from 'next-intl/server';
import { safeNextPath } from '@/lib/auth/redirect';
import { SignInForm } from './sign-in-form';

const REASONS = ['disabled', 'link'] as const;
type Reason = (typeof REASONS)[number];

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reason?: string }>;
}) {
  const { next, reason } = await searchParams;
  const t = await getTranslations('SignIn');
  const known = REASONS.includes(reason as Reason) ? (reason as Reason) : null;

  return (
    <main className="mx-auto flex min-h-dvh max-w-[420px] flex-col justify-center gap-6 px-4 py-10">
      <div className="flex flex-col gap-1">
        <p className="text-dense font-medium text-ink-muted">Fieldbook</p>
        <h1 className="text-page font-semibold">{t('title')}</h1>
        <p className="text-dense text-ink-muted">{t('intro')}</p>
      </div>
      {known && (
        <p
          role="alert"
          className="rounded-sm border border-warn bg-warn-tint px-3 py-2 text-dense text-warn"
        >
          {t(`reason.${known}`)}
        </p>
      )}
      <SignInForm next={safeNextPath(next)} />
    </main>
  );
}
