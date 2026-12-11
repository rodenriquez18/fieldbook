import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/shell/page-header';
import { cn } from '@/lib/cn';
import { invitableRoles, isDatafieldAdmin, ownedCompanies } from '@/lib/auth/permissions';
import { requireActiveUser } from '@/lib/auth/session';
import { cancelInvite, resendInvite } from '@/lib/invites/actions';
import { createClient } from '@/lib/supabase/server';
import type { Tone } from '@/lib/status';
import { InviteForm, NewOrganizationForm } from './forms';

const INVITE_TONE: Record<string, Tone> = {
  open: 'info',
  accepted: 'ok',
  expired: 'warn',
  cancelled: 'neutral',
};

export default async function PeoplePage({
  searchParams,
}: {
  searchParams: Promise<{ org?: string }>;
}) {
  const user = await requireActiveUser();
  const admin = isDatafieldAdmin(user);
  const owned = ownedCompanies(user);
  if (!admin && owned.length === 0) notFound();

  const t = await getTranslations('People');
  const r = await getTranslations('Roles');
  const format = await getFormatter();
  const supabase = await createClient();
  const { org } = await searchParams;

  // Organizations this user manages: all of them for admins (RLS shows staff everything).
  const { data: orgs } = admin
    ? await supabase
        .from('organizations')
        .select('id, code, name, kind')
        .order('kind')
        .order('code')
    : {
        data: owned.map((m) => ({
          id: m.organizationId,
          code: m.organizationCode,
          name: m.organizationName,
          kind: m.organizationKind,
        })),
      };
  const list = orgs ?? [];
  const current =
    list.find((o) => o.id === org) ?? list.find((o) => o.kind === 'manufacturer') ?? list[0];
  if (!current) notFound();

  const [{ data: members }, { data: invites }] = await Promise.all([
    supabase
      .from('memberships')
      .select('id, status, profiles ( email, full_name ), membership_roles ( role )')
      .eq('organization_id', current.id)
      .order('created_at'),
    supabase.rpc('list_invites', { p_org: current.id }),
  ]);
  const roles = invitableRoles(user, current.kind);

  return (
    <>
      <PageHeader
        title={t('title')}
        actions={
          admin ? (
            <Link className="text-dense text-accent underline" href="/experts">
              {t('expertProfiles')}
            </Link>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-8 px-4 py-6 md:px-8">
        {admin && (
          <nav aria-label={t('organizations')} className="flex flex-wrap gap-2">
            {list.map((o) => (
              <Link
                key={o.id}
                href={`/people?org=${o.id}`}
                aria-current={o.id === current.id ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 items-center rounded-sm border px-3 text-dense',
                  o.id === current.id
                    ? 'border-accent bg-accent-tint font-medium'
                    : 'border-rule bg-surface',
                )}
              >
                {o.name}
              </Link>
            ))}
          </nav>
        )}

        <section aria-labelledby="members" className="flex flex-col gap-3">
          <h2 id="members" className="text-title font-semibold">
            {t('membersOf', { name: current.name })}
          </h2>
          {(members ?? []).length === 0 ? (
            <p className="text-body text-ink-muted">{t('noMembers')}</p>
          ) : (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(members ?? []).map((m) => (
                <li
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                >
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-body">
                      {m.profiles?.full_name || m.profiles?.email}
                    </span>
                    {m.profiles?.full_name && (
                      <span className="truncate text-dense text-ink-muted">{m.profiles.email}</span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {m.membership_roles.map((x) => (
                      <Badge key={x.role} tone="neutral">
                        {r(x.role)}
                      </Badge>
                    ))}
                    {m.status === 'disabled' && <Badge tone="bad">{t('disabled')}</Badge>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="invites" className="flex flex-col gap-3">
          <h2 id="invites" className="text-title font-semibold">
            {t('invites')}
          </h2>
          {(invites ?? []).length === 0 ? (
            <p className="text-body text-ink-muted">{t('noInvites')}</p>
          ) : (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(invites ?? []).map((i) => (
                <li
                  key={i.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-body">{i.email}</span>
                    <span className="text-dense text-ink-muted">
                      {i.roles.map((x) => r(x)).join(', ')} ·{' '}
                      {t('expires', {
                        date: format.dateTime(new Date(i.expires_at), { dateStyle: 'medium' }),
                      })}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={INVITE_TONE[i.status] ?? 'neutral'}>
                      {t(`inviteStatus.${i.status}`)}
                    </Badge>
                    {(i.status === 'open' || i.status === 'expired') && (
                      <>
                        <form action={resendInvite}>
                          <input type="hidden" name="inviteId" value={i.id} />
                          <input type="hidden" name="email" value={i.email} />
                          <Button size="dense" variant="secondary">
                            {t('resend')}
                          </Button>
                        </form>
                        <form action={cancelInvite}>
                          <input type="hidden" name="inviteId" value={i.id} />
                          <Button size="dense" variant="tertiary">
                            {t('cancel')}
                          </Button>
                        </form>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {roles.length > 0 && (
          <section aria-labelledby="invite" className="flex flex-col gap-3">
            <h2 id="invite" className="text-title font-semibold">
              {t('inviteSomeone')}
            </h2>
            <InviteForm organizationId={current.id} roles={roles} />
          </section>
        )}

        {admin && (
          <section
            aria-labelledby="new-org"
            className="flex flex-col gap-3 border-t border-rule pt-6"
          >
            <h2 id="new-org" className="text-title font-semibold">
              {t('newOrg')}
            </h2>
            <NewOrganizationForm />
          </section>
        )}
      </div>
    </>
  );
}
