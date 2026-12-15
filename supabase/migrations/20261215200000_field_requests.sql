-- "Request a field" (spec Experiment designer, "Who designs"): Datafield designers build every
-- program so data from different factories can be combined; manufacturers propose a field through
-- "Request a field". A request never changes a protocol: a designer accepts it (and adds the field
-- to a new draft version) or declines it with a reason. Requests are append-only apart from the
-- single response, and audited.

create type public.field_request_status as enum ('open', 'accepted', 'declined');

create table public.field_requests (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete restrict,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  requested_by uuid not null references public.profiles (id) on delete restrict,
  field_name text not null check (length(btrim(field_name)) between 1 and 120),
  reason text not null check (length(btrim(reason)) between 1 and 2000),
  status public.field_request_status not null default 'open',
  response text,
  responded_by uuid references public.profiles (id) on delete restrict,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'open') = (responded_at is null)),
  check (status <> 'declined' or length(btrim(coalesce(response, ''))) > 0)
);
create index field_requests_program on public.field_requests (program_id, status);
create index field_requests_organization on public.field_requests (organization_id);

-- Only the response columns may be filled, once.
create function private.field_requests_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or old.status <> 'open'
     or (new.id, new.program_id, new.organization_id, new.requested_by, new.field_name, new.reason, new.created_at)
        is distinct from
        (old.id, old.program_id, old.organization_id, old.requested_by, old.field_name, old.reason, old.created_at) then
    raise exception 'a field request is answered once and never changed' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger field_requests_guard before update or delete on public.field_requests
  for each row execute function private.field_requests_guard();
create trigger audit_field_requests after insert or update on public.field_requests
  for each row execute function private.audit_row_change();

alter table public.field_requests enable row level security;
-- Datafield staff see every request; a manufacturer sees its own company's requests only.
create policy field_requests_select on public.field_requests for select to authenticated
  using (private.is_datafield_staff() or private.is_member_of(organization_id));
revoke all on public.field_requests from anon, authenticated;
grant select on public.field_requests to authenticated;

-- A company owner, supervisor or operator of a manufacturer assigned to the program proposes a field.
create function public.request_field(p_program uuid, p_org uuid, p_field_name text, p_reason text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not (private.has_role(p_org, 'company_owner') or private.has_role(p_org, 'supervisor')
          or private.has_role(p_org, 'operator')) then
    raise exception 'only people of the assigned manufacturer request a field' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.assignments a where a.program_id = p_program and a.organization_id = p_org) then
    raise exception 'your company isn''t assigned to this program' using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_field_name, ''))) = 0 or length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'name the field and say why it is needed' using errcode = 'check_violation';
  end if;
  if (select count(*) from public.field_requests
       where organization_id = p_org and status = 'open') >= 20 then
    raise exception 'your company already has 20 open requests; wait for Datafield to answer them'
      using errcode = 'P0001';
  end if;
  insert into public.field_requests (program_id, organization_id, requested_by, field_name, reason)
  values (p_program, p_org, auth.uid(), btrim(p_field_name), btrim(p_reason))
  returning id into v_id;
  return v_id;
end;
$$;

-- A Datafield designer answers: accepted (the field goes into a new draft version) or declined with a reason.
create function public.respond_field_request(p_request uuid, p_accept boolean, p_response text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.field_requests;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers answer field requests' using errcode = 'insufficient_privilege';
  end if;
  select * into r from public.field_requests where id = p_request for update;
  if r.id is null then
    raise exception 'field request not found' using errcode = 'no_data_found';
  end if;
  if r.status <> 'open' then
    raise exception 'this request was already answered' using errcode = 'P0001';
  end if;
  if not p_accept and length(btrim(coalesce(p_response, ''))) = 0 then
    raise exception 'say why the field is declined' using errcode = 'check_violation';
  end if;
  update public.field_requests
     set status = case when p_accept then 'accepted' else 'declined' end::public.field_request_status,
         response = nullif(btrim(coalesce(p_response, '')), ''),
         responded_by = auth.uid(), responded_at = now()
   where id = r.id;
end;
$$;

revoke all on function private.field_requests_guard(),
  public.request_field(uuid, uuid, text, text), public.respond_field_request(uuid, boolean, text)
  from public, anon, authenticated;
grant execute on function public.request_field(uuid, uuid, text, text),
  public.respond_field_request(uuid, boolean, text) to authenticated;
