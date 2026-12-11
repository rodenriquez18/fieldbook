import { expect, test } from '@playwright/test';
import { admin, apiAs, createMember, signInAs } from './support/auth';

/**
 * QA-001: Manufacturer A opens Manufacturer B's records by URL or API -> access denied.
 * Covers every table that exists so far; each new table (runs, samples, evidence...) must be
 * added here when it arrives. Also QA-044 groundwork: no access to another company's files.
 */

test('QA-001 by API: manufacturer A gets nothing of manufacturer B, even with B ids', async () => {
  const a = await createMember(['company_owner']);
  const b = await createMember(['company_owner']);
  const bOperator = await createMember(['operator']);
  // Put B's operator into B and give B an open invite.
  const db = admin();
  await db
    .from('memberships')
    .update({ organization_id: b.organizationId })
    .eq('id', bOperator.membershipId);
  const bApi = await apiAs(b.email);
  const invite = await bApi.rpc('create_invite', {
    p_org: b.organizationId,
    p_email: 'pending@mfr-b.example.test',
    p_roles: ['operator'],
  });
  expect(invite.error).toBeNull();

  const api = await apiAs(a.email);

  const org = await api.from('organizations').select('id, code').eq('id', b.organizationId);
  expect(org.error).toBeNull();
  expect(org.data).toEqual([]);

  const allOrgs = await api.from('organizations').select('code');
  expect(allOrgs.data?.map((o) => o.code)).toEqual([a.organizationCode]);

  const people = await api.from('profiles').select('id').in('id', [b.userId, bOperator.userId]);
  expect(people.data).toEqual([]);

  const members = await api
    .from('memberships')
    .select('id')
    .eq('organization_id', b.organizationId);
  expect(members.data).toEqual([]);

  const roles = await api
    .from('membership_roles')
    .select('membership_id')
    .eq('membership_id', b.membershipId);
  expect(roles.data).toEqual([]);

  const invites = await api.rpc('list_invites', { p_org: b.organizationId });
  expect(invites.error?.code).toBe('42501');

  const write = await api
    .from('organizations')
    .update({ name: 'Hijacked' })
    .eq('id', b.organizationId)
    .select('id');
  expect(write.data ?? []).toEqual([]);
  const after = await db.from('organizations').select('name').eq('id', b.organizationId).single();
  expect(after.data?.name).not.toBe('Hijacked');

  const grant = await api
    .from('membership_roles')
    .insert({ membership_id: b.membershipId, role: 'operator' });
  expect(grant.error?.code).toBe('42501');

  const invitesTable = await api.from('invites').select('*');
  expect(invitesTable.error?.code).toBe('42501');
});

test('QA-044 groundwork: a manufacturer can list or read no stored files', async () => {
  const a = await createMember(['company_owner']);
  const api = await apiAs(a.email);
  const buckets = await api.storage.listBuckets();
  expect(buckets.data ?? []).toEqual([]);
});

test('QA-001 by URL: manufacturer A cannot open manufacturer B in the app', async ({ page }) => {
  const a = await createMember(['company_owner']);
  const b = await createMember(['company_owner']);
  await signInAs(page, a.email, `/people?org=${b.organizationId}`);
  // The page falls back to A's own company and never shows B.
  await expect(page.getByRole('heading', { name: new RegExp(a.organizationCode) })).toBeVisible();
  await expect(page.getByText(b.organizationCode)).toHaveCount(0);
  await expect(page.getByText(b.email)).toHaveCount(0);
});
