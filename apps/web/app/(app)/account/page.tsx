import { getTranslations } from 'next-intl/server';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/shell/page-header';
import { signOut } from '@/lib/auth/actions';
import { requireActiveUser } from '@/lib/auth/session';

export default async function AccountPage() {
  const user = await requireActiveUser();
  const t = await getTranslations('Account');
  const s = await getTranslations('Shell');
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
            <dt className="text-dense font-medium text-ink-muted">{t('organisations')}</dt>
            {user.memberships.map((m) => (
              <dd key={m.id} className="text-body">
                {m.organizationName}{' '}
                <span className="font-mono text-dense text-ink-muted">{m.organizationCode}</span>
              </dd>
            ))}
          </div>
        </dl>
        <form action={signOut}>
          <Button variant="secondary">{s('signOut')}</Button>
        </form>
      </div>
    </>
  );
}
