import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

const REASONS = [
  'invite_not_found',
  'invite_revoked',
  'invite_used',
  'invite_expired',
  'invite_wrong_account',
  'membership_disabled',
] as const;
type Reason = (typeof REASONS)[number];

export default async function InviteProblemPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const { reason } = await searchParams;
  const known: Reason = REASONS.includes(reason as Reason)
    ? (reason as Reason)
    : 'invite_not_found';
  const t = await getTranslations('InviteProblem');
  return (
    <main className="mx-auto flex min-h-dvh max-w-[420px] flex-col justify-center gap-4 px-4 py-10">
      <p className="text-dense font-medium text-ink-muted">Fieldbook</p>
      <h1 className="text-page font-semibold">{t('title')}</h1>
      <p
        role="alert"
        className="rounded-sm border border-warn bg-warn-tint px-3 py-2 text-dense text-warn"
      >
        {t(`reason.${known}`)}
      </p>
      <Link
        prefetch={false}
        href="/sign-in"
        className="text-dense text-accent underline-offset-4 hover:underline"
      >
        {t('signIn')}
      </Link>
    </main>
  );
}
