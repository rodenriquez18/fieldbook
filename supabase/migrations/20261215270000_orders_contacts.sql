-- Manufacturer portal, step 1 (decision 0006): decline an order, and an assigned program manager.
--
-- * An order is the agreement Tenkara offers a manufacturer for a program. The company owner
--   accepts it (already built) or now declines it with a reason. A declined agreement can't be
--   accepted; Tenkara withdraws it and offers a new version if terms change. Agreements are frozen,
--   so the decline is its own append-only record.
-- * Each assignment can name a Tenkara staff member as the manufacturer's program manager, their
--   point of contact. Manufacturers see that person's name and email, nothing else about staff.

create table public.agreement_declines (
  agreement_id uuid primary key references public.agreements (id) on delete restrict,
  declined_by uuid not null references public.profiles (id) on delete restrict,
  reason text not null check (length(btrim(reason)) between 1 and 2000),
  declined_at timestamptz not null default now()
);
create trigger agreement_declines_append_only before update or delete on public.agreement_declines
  for each row execute function private.refuse_change();
create trigger audit_agreement_declines after insert on public.agreement_declines
  for each row execute function private.audit_row_change();
alter table public.agreement_declines enable row level security;
create policy agreement_declines_select on public.agreement_declines for select to authenticated
  using (exists (select 1 from public.agreements a where a.id = agreement_id
                  and (private.is_datafield_staff() or private.is_member_of(a.organization_id))));
revoke all on public.agreement_declines from anon, authenticated;
grant select on public.agreement_declines to authenticated;

create function public.decline_agreement(p_agreement uuid, p_reason text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.agreements;
begin
  select * into a from public.agreements where id = p_agreement;
  if a.id is null or not private.has_role(a.organization_id, 'company_owner') then
    raise exception 'only the company owner declines an order' using errcode = 'insufficient_privilege';
  end if;
  if a.withdrawn_at is not null then
    raise exception 'this agreement was withdrawn' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.agreement_acceptances where agreement_id = p_agreement) then
    raise exception 'this agreement was already accepted' using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'say why you decline, so Tenkara can adjust the order' using errcode = 'check_violation';
  end if;
  insert into public.agreement_declines (agreement_id, declined_by, reason)
  values (p_agreement, auth.uid(), btrim(p_reason));
end;
$$;

-- A declined agreement can't be accepted.
create function private.refuse_declined_acceptance() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.agreement_declines where agreement_id = new.agreement_id) then
    raise exception 'this order was declined; Tenkara will send a new version' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger agreement_acceptances_not_declined before insert on public.agreement_acceptances
  for each row execute function private.refuse_declined_acceptance();

-- Program manager per assignment.
alter table public.assignments add column program_manager_id uuid references public.profiles (id) on delete restrict;
grant select (program_manager_id) on public.assignments to authenticated;

create function public.set_program_manager(p_assignment uuid, p_user uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (private.is_designer() or private.is_datafield_admin()) then
    raise exception 'only Tenkara designers or admins assign a program manager' using errcode = 'insufficient_privilege';
  end if;
  if p_user is not null and not exists (
       select 1 from public.memberships m join public.organizations o on o.id = m.organization_id
        where m.user_id = p_user and m.status = 'active' and o.kind = 'datafield') then
    raise exception 'the program manager must be active Tenkara staff' using errcode = 'check_violation';
  end if;
  update public.assignments set program_manager_id = p_user where id = p_assignment;
  if not found then
    raise exception 'assignment not found' using errcode = 'no_data_found';
  end if;
end;
$$;

-- The signed-in person's Tenkara contacts: one row per assignment of a company they belong to.
create function public.my_program_managers()
returns table (assignment_id uuid, program_code text, program_name text, manager_name text, manager_email text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, p.code, p.name, pr.full_name, pr.email
    from public.assignments a
    join public.programs p on p.id = a.program_id
    join public.profiles pr on pr.id = a.program_manager_id
   where private.is_member_of(a.organization_id)
   order by p.code;
$$;

revoke all on function public.decline_agreement(uuid, text), private.refuse_declined_acceptance(),
  public.set_program_manager(uuid, uuid), public.my_program_managers() from public, anon, authenticated;
grant execute on function public.decline_agreement(uuid, text), public.set_program_manager(uuid, uuid),
  public.my_program_managers() to authenticated;
