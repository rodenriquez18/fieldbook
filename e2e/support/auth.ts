import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import type { Page } from '@playwright/test';

/**
 * Test-only helpers against the LOCAL Supabase stack. The secret key here is the CLI's local
 * default (scripts/local-supabase-env.sh); it never exists in the app's browser code.
 */
function env(name: string): string {
  const value = process.env[name];
  if (!value)
    throw new Error(`${name} is required for e2e tests (eval "$(scripts/local-supabase-env.sh)")`);
  return value;
}

export const admin = () =>
  createClient(env('SUPABASE_URL'), env('SUPABASE_SECRET_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

type Role =
  | 'admin'
  | 'program_designer'
  | 'data_reviewer'
  | 'expert_reviewer'
  | 'payment_approver'
  | 'finance'
  | 'company_owner'
  | 'supervisor'
  | 'operator';

export interface TestMember {
  email: string;
  userId: string;
  organizationId: string;
  organizationCode: string;
  organizationName: string;
  membershipId: string;
}

const suffix = () => randomBytes(3).toString('hex').toUpperCase();

/** A confirmed user with an active membership and roles in a fresh synthetic organisation. */
export async function createMember(
  roles: Role[],
  kind: 'manufacturer' | 'datafield' = 'manufacturer',
): Promise<TestMember> {
  const db = admin();
  const code = kind === 'datafield' ? 'DATAFIELD' : `MFR-${suffix()}`;
  const email = `e2e-${suffix().toLowerCase()}@${code.toLowerCase()}.example.test`;

  let organizationId: string;
  let organizationName = kind === 'datafield' ? 'Datafield (synthetic)' : `Synthetic ${code}`;
  if (kind === 'datafield') {
    const existing = await db
      .from('organizations')
      .select('id, name')
      .eq('kind', 'datafield')
      .maybeSingle();
    if (existing.data) {
      organizationId = existing.data.id;
      organizationName = existing.data.name;
    } else {
      const org = await db
        .from('organizations')
        .insert({ kind, code, name: organizationName })
        .select('id')
        .single();
      if (org.error?.code === '23505') {
        // Another parallel worker created it first (fresh database): use theirs.
        const theirs = await db.from('organizations').select('id').eq('code', code).single();
        if (theirs.error) throw theirs.error;
        organizationId = theirs.data.id;
      } else if (org.error) throw org.error;
      else organizationId = org.data.id;
    }
  } else {
    const org = await db
      .from('organizations')
      .insert({ kind, code, name: organizationName })
      .select('id')
      .single();
    if (org.error) throw org.error;
    organizationId = org.data.id;
  }

  const created = await db.auth.admin.createUser({ email, email_confirm: true });
  if (created.error) throw created.error;
  const userId = created.data.user.id;

  const membership = await db
    .from('memberships')
    .insert({ organization_id: organizationId, user_id: userId })
    .select('id')
    .single();
  if (membership.error) throw membership.error;
  const granted = await db
    .from('membership_roles')
    .insert(roles.map((role) => ({ membership_id: membership.data.id, role })));
  if (granted.error) throw granted.error;

  return {
    email,
    userId,
    organizationId,
    organizationCode: code,
    organizationName,
    membershipId: membership.data.id,
  };
}

/** Sign in through the real /auth/confirm route with a one-time token (no email needed). */
export async function signInAs(page: Page, email: string, next = '/today'): Promise<void> {
  const link = await admin().auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error) throw link.error;
  const token = link.data.properties.hashed_token;
  await page.goto(
    `/auth/confirm?token_hash=${token}&type=magiclink&next=${encodeURIComponent(next)}`,
  );
  await hydrated(page);
}

/**
 * Wait until the page is interactive (the app sets data-hydrated on <html>). Typing into a
 * controlled field before hydration is lost on slower WebKit runs, so call this after a full
 * navigation and before filling in a form.
 */
export async function hydrated(page: Page): Promise<void> {
  await page.locator('html[data-hydrated="true"]').waitFor({ state: 'attached', timeout: 30_000 });
}

/** The newest email Mailpit received for an address, or null. */
export async function latestEmailTo(
  email: string,
): Promise<{ html: string; subject: string } | null> {
  const base = env('MAILPIT_URL');
  const search = await fetch(`${base}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
  const found = (await search.json()) as { messages?: { ID: string; Subject: string }[] };
  const first = found.messages?.[0];
  if (!first) return null;
  const message = (await (await fetch(`${base}/api/v1/message/${first.ID}`)).json()) as {
    HTML: string;
  };
  return { html: message.HTML, subject: first.Subject };
}

export function firstLink(html: string): string {
  const match = /href="([^"]+)"/.exec(html);
  if (!match?.[1]) throw new Error('no link in email');
  return match[1].replace(/&amp;/g, '&');
}

/**
 * A Supabase client signed in as this user, exactly as their browser would be (publishable key +
 * their own session token), for testing what the API itself allows, bypassing the screens.
 */
export async function apiAs(email: string) {
  const link = await admin().auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error) throw link.error;
  const client = createClient(env('SUPABASE_URL'), env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const verified = await client.auth.verifyOtp({
    type: 'magiclink',
    token_hash: link.data.properties.hashed_token,
  });
  if (verified.error) throw verified.error;
  return client;
}
