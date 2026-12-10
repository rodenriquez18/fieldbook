-- M1.3 Append-only audit log. Spec: Architecture > design rules ("an append-only audit log for
-- every state change"); Data model > System; QA-050 ("Admin tries to delete approved audit
-- history: blocked").
--
-- Rows can only ever be inserted. UPDATE, DELETE and TRUNCATE are refused by triggers for every
-- role, including service_role and postgres. Identity changes are recorded automatically by
-- triggers; server actions record their own events through public.write_audit_event(), which
-- only the service role may call.

create table public.audit_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  -- No foreign keys: history must outlive the rows it describes.
  actor_id uuid,
  organization_id uuid,
  action text not null check (action ~ '^[a-z_]+(\.[a-z_]+)+$'),
  entity_type text not null check (length(entity_type) > 0),
  entity_id text,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object')
);
create index audit_log_entity on public.audit_log (entity_type, entity_id, occurred_at);
create index audit_log_organization on public.audit_log (organization_id, occurred_at);

-- ---------------------------------------------------------------------------
-- Append-only enforcement
-- ---------------------------------------------------------------------------
create function private.refuse_audit_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_log is append-only: % is not allowed', tg_op
    using errcode = 'insufficient_privilege',
          hint = 'Corrections are new events, never edits.';
end;
$$;

create trigger audit_log_no_update_delete
  before update or delete on public.audit_log
  for each row execute function private.refuse_audit_change();

create trigger audit_log_no_truncate
  before truncate on public.audit_log
  for each statement execute function private.refuse_audit_change();

-- ---------------------------------------------------------------------------
-- Writing events
-- ---------------------------------------------------------------------------
create function private.audit(
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_organization_id uuid,
  p_details jsonb,
  p_actor_id uuid default auth.uid()
) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (actor_id, organization_id, action, entity_type, entity_id, details)
  values (p_actor_id, p_organization_id, p_action, p_entity_type, p_entity_id,
          coalesce(p_details, '{}'::jsonb));
$$;

-- For server actions (service role): the server states who acted, since it has no auth.uid().
create function public.write_audit_event(
  p_actor_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_organization_id uuid default null,
  p_details jsonb default '{}'::jsonb
) returns void
language sql
security definer
set search_path = ''
as $$
  select private.audit(p_action, p_entity_type, p_entity_id, p_organization_id, p_details, p_actor_id);
$$;

revoke all on function public.write_audit_event(uuid, text, text, text, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.write_audit_event(uuid, text, text, text, uuid, jsonb)
  to service_role;
revoke all on function private.audit(text, text, text, uuid, jsonb, uuid) from public;

-- Automatic events for identity changes. Sensitive columns are never copied into the log.
create function private.audit_row_change() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) - 'token_hash' end;
  new_row jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) - 'token_hash' end;
  row_data jsonb := coalesce(new_row, old_row);
  entity text := coalesce(row_data ->> 'id', row_data ->> 'membership_id');
  org uuid;
begin
  org := case tg_table_name
    when 'organizations' then (row_data ->> 'id')::uuid
    when 'memberships' then (row_data ->> 'organization_id')::uuid
    when 'invites' then (row_data ->> 'organization_id')::uuid
    when 'membership_roles' then (
      select m.organization_id from public.memberships m
      where m.id = (row_data ->> 'membership_id')::uuid)
  end;
  if tg_op = 'UPDATE' and old_row = new_row then
    return null;
  end if;
  perform private.audit(
    tg_table_name || '.' || case tg_op when 'INSERT' then 'inserted'
                                       when 'UPDATE' then 'updated'
                                       else 'deleted' end,
    tg_table_name,
    entity,
    org,
    jsonb_strip_nulls(jsonb_build_object('old', old_row, 'new', new_row))
  );
  return null;
end;
$$;

create trigger audit_organizations after insert or update or delete on public.organizations
  for each row execute function private.audit_row_change();
create trigger audit_memberships after insert or update or delete on public.memberships
  for each row execute function private.audit_row_change();
create trigger audit_membership_roles after insert or update or delete on public.membership_roles
  for each row execute function private.audit_row_change();
create trigger audit_invites after insert or update or delete on public.invites
  for each row execute function private.audit_row_change();
create trigger audit_profiles after update on public.profiles
  for each row execute function private.audit_row_change();

-- ---------------------------------------------------------------------------
-- Access: only Datafield admins read; nobody writes directly through the API.
-- ---------------------------------------------------------------------------
alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;

create policy audit_log_select_admin on public.audit_log for select to authenticated
  using (private.is_datafield_admin());
