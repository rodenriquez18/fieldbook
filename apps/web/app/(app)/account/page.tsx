import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { SignOutButton } from '@/components/work/sign-out-button';
import { isDatafieldAdmin } from '@/lib/auth/permissions';
import { canDesign, datafieldRoles } from '@/lib/work/staff';
import { requireActiveUser } from '@/lib/auth/session';
import { ViewAsSwitcher } from '@/components/view-as/view-as-switcher';
import { viewAsEnvironment, viewAsRoleOf } from '@/lib/view-as/roles';

export default async function AccountPage() {
  const user = await requireActiveUser();
  const t = await getTranslations('Account');
  const s = await getTranslations('Shell');
  const demoRole = viewAsRoleOf(user.email);
  const offerViewAs =
    viewAsEnvironment(process.env.APP_ENV) && (isDatafieldAdmin(user) || demoRole !== null);
  return (
    <>
      <PageHeader title={s('pages.account.title')} />
      <div className="flex max-w-[720px] flex-col gap-6 px-4 py-6 md:px-8">
        <dl className="flex flex-col gap-4">
          <div>
            <dt className="text-dense font-medium text-ink-muted">{t('email')}</dt>
            <dd className="text-body">{user.email}</dd>
          </div>
          <div>
            <dt className="text-dense font-medium text-ink-muted">{t('organizations')}</dt>
            {user.memberships.map((m) => (
              <dd key={m.id} className="text-body">
                {m.organizationName}
              </dd>
            ))}
          </div>
        </dl>
        {isDatafieldAdmin(user) && (
          <Link prefetch={false} href="/jobs" className="text-body text-accent underline">
            {t('jobs')}
          </Link>
        )}
        {(isDatafieldAdmin(user) || canDesign(datafieldRoles(user))) && (
          <Link
            prefetch={false}
            href="/approved-equipment"
            className="text-body text-accent underline"
          >
            {t('approvedEquipment')}
          </Link>
        )}
        <Link prefetch={false} href="/sops" className="text-body text-accent underline">
          {t('sops')}
        </Link>
        <Link prefetch={false} href="/guide" className="text-body text-accent underline">
          {s('guideLink')}
        </Link>
        {offerViewAs && <ViewAsSwitcher current={demoRole} />}
        <SignOutButton userId={user.id} label={s('signOut')} />
      </div>
    </>
  );
}
