-- Redactions at the data rights review (spec: Dataset Studio, "a qualified legal reviewer checks the
-- contents for proprietary formulations, supplier-specific details, confidential production
-- methods… The reviewer can require fields to be redacted or replaced with codes").
-- * The reviewer (an admin, as for the data rights sign-off) looks at a built release and requires a
--   field (a protocol variable) or a batch-sheet ingredient to be removed or replaced with codes,
--   with the reason.
-- * Redactions come before any sign-off: the release is rebuilt with them (the worker applies them
--   to the build input, which is then pinned, so a rebuild gives the same files) and signed after.
-- * They are never changed or deleted; the quality report lists what was hidden and why, never the
--   hidden values. Generator v2 releases only (version 1 is kept for reproducing old releases).

create table public.release_redactions (
  id uuid primary key default gen_random_uuid(),
  release_id uuid not null references public.dataset_releases (id) on delete restrict,
  target text not null check (target in ('variable', 'ingredient')),
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  action text not null check (action in ('remove', 'code')),
  reason text not null check (length(btrim(reason)) between 1 and 1000),
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (release_id, target, key)
);
create trigger release_redactions_append_only before update or delete on public.release_redactions
  for each row execute function private.refuse_change();
create trigger audit_release_redactions after insert on public.release_redactions
  for each row execute function private.audit_row_change();

alter table public.release_redactions enable row level security;
create policy release_redactions_select on public.release_redactions for select to authenticated
  using (private.is_datafield_staff());
revoke all on public.release_redactions from anon, authenticated;
grant select on public.release_redactions to authenticated;

-- The fields and ingredients a release can redact: those of its program's protocol versions.
create function public.release_redactable(p_release uuid)
  returns table (target text, key text, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct 'variable', v.key, v.name
    from public.dataset_releases d
    join public.protocol_versions pv on pv.program_id = d.program_id
    join public.variables v on v.protocol_version_id = pv.id
   where d.id = p_release and private.is_datafield_staff() and v.data_type <> 'photo'
  union
  select distinct 'ingredient', i.key, i.name
    from public.dataset_releases d
    join public.protocol_versions pv on pv.program_id = d.program_id
    join public.formula_ingredients i on i.protocol_version_id = pv.id
   where d.id = p_release and private.is_datafield_staff()
  order by 1, 2;
$$;

create function public.redact_release_field(p_release uuid, p_target text, p_key text, p_action text,
  p_reason text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.dataset_releases;
begin
  if not private.is_datafield_admin() then
    raise exception 'redactions are required by the data rights reviewer (an admin)' using errcode = 'insufficient_privilege';
  end if;
  select * into d from public.dataset_releases where id = p_release for update;
  if not found then
    raise exception 'release not found' using errcode = 'no_data_found';
  end if;
  if d.generator_version <> 'fieldbook-release/2' then
    raise exception 'redactions need generator fieldbook-release/2; build a new release version' using errcode = 'P0001';
  end if;
  if d.status <> 'built' then
    raise exception 'redact a built release (it is %)', d.status using errcode = 'P0001';
  end if;
  if exists (select 1 from public.release_signoffs s where s.release_id = p_release) then
    raise exception 'redactions come before the sign-offs; build a new release version to redact more'
      using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'give the reason for the redaction' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.release_redactable(p_release) r where r.target = p_target and r.key = p_key) then
    raise exception 'no % "%" in this program', p_target, p_key using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.release_redactions r where r.release_id = p_release and r.target = p_target and r.key = p_key) then
    raise exception 'this % is already redacted in this release', p_target using errcode = 'unique_violation';
  end if;
  insert into public.release_redactions (release_id, target, key, action, reason, created_by)
  values (p_release, p_target, p_key, p_action, btrim(p_reason), auth.uid());
  -- Rebuild with the redaction; the earlier files are replaced.
  update public.dataset_releases set status = 'building', checks = null where id = p_release;
  perform public.enqueue_job('release.build', 'release.build:' || p_release::text || ':redact:' || gen_random_uuid()::text,
                             jsonb_build_object('release_id', p_release));
end;
$$;

revoke all on function public.release_redactable(uuid), public.redact_release_field(uuid, text, text, text, text)
  from public, anon;
grant execute on function public.release_redactable(uuid), public.redact_release_field(uuid, text, text, text, text)
  to authenticated, service_role;
