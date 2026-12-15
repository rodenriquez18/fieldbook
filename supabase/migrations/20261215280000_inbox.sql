-- Notifications for manufacturers (decision 0006, Ben's "Notifications"). Slack serves Tenkara
-- staff; manufacturers get an in-app inbox. Items carry codes and a link only, never evidence or
-- confidential data. They are written by triggers on the events a company needs to act on, read
-- state is per person, and items are never deleted.

create table public.inbox_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  kind text not null check (kind in ('order_offered', 'correction_requested', 'live_photo_requested',
    'task_added', 'field_request_answered', 'payment_released')),
  program_code text,
  ref text check (length(ref) <= 200),
  link text not null check (link ~ '^/[A-Za-z0-9/_-]*$'),
  created_at timestamptz not null default clock_timestamp()
);
create index inbox_items_org on public.inbox_items (organization_id, created_at desc);
create trigger inbox_items_append_only before update or delete on public.inbox_items
  for each row execute function private.refuse_change();

create table public.inbox_reads (
  item_id uuid not null references public.inbox_items (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete restrict,
  read_at timestamptz not null default now(),
  primary key (item_id, user_id)
);

alter table public.inbox_items enable row level security;
alter table public.inbox_reads enable row level security;
create policy inbox_items_select on public.inbox_items for select to authenticated
  using (private.is_member_of(organization_id));
create policy inbox_reads_select on public.inbox_reads for select to authenticated
  using (user_id = auth.uid());
revoke all on public.inbox_items, public.inbox_reads from anon, authenticated;
grant select on public.inbox_items, public.inbox_reads to authenticated;

create function private.inbox_add(p_org uuid, p_kind text, p_program uuid, p_ref text, p_link text) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.inbox_items (organization_id, kind, program_code, ref, link)
  select p_org, p_kind, (select code from public.programs where id = p_program), left(p_ref, 200), p_link
   where p_org is not null;
$$;

create function private.inbox_from_event() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
begin
  case tg_table_name
    when 'agreements' then
      perform private.inbox_add(new.organization_id, 'order_offered', new.program_id, 'v' || new.version,
        '/agreements/' || new.id);
    when 'runs' then
      if new.quality_status = 'needs_correction' and old.quality_status is distinct from 'needs_correction' then
        perform private.inbox_add(private.run_org(new.id), 'correction_requested', new.program_id, new.code,
          '/runs/' || new.id);
      end if;
    when 'evidence_requests' then
      select * into r from public.runs where id = new.run_id;
      perform private.inbox_add(private.run_org(new.run_id), 'live_photo_requested', r.program_id, r.code,
        '/samples/' || new.sample_id);
    when 'checklist_items' then
      perform private.inbox_add(a.organization_id, 'task_added', a.program_id, new.title, '/checklist/' || new.id)
         from public.assignments a where a.id = new.assignment_id;
    when 'field_requests' then
      if new.status <> 'open' and old.status = 'open' then
        perform private.inbox_add(new.organization_id, 'field_request_answered', new.program_id, new.field_name,
          '/company');
      end if;
    when 'payments' then
      if new.status = 'released' and old.status is distinct from 'released' then
        perform private.inbox_add(a.organization_id, 'payment_released', a.program_id, null, '/company/payments')
           from public.assignments a where a.id = new.assignment_id;
      end if;
  end case;
  return new;
end;
$$;

create trigger inbox_agreements after insert on public.agreements
  for each row execute function private.inbox_from_event();
create trigger inbox_runs after update of quality_status on public.runs
  for each row execute function private.inbox_from_event();
create trigger inbox_evidence_requests after insert on public.evidence_requests
  for each row execute function private.inbox_from_event();
create trigger inbox_checklist_items after insert on public.checklist_items
  for each row execute function private.inbox_from_event();
create trigger inbox_field_requests after update of status on public.field_requests
  for each row execute function private.inbox_from_event();
create trigger inbox_payments after update of status on public.payments
  for each row execute function private.inbox_from_event();

-- Mark items read for the signed-in person: the given ones, or all visible ones when null.
create function public.mark_inbox_read(p_items uuid[] default null) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  insert into public.inbox_reads (item_id, user_id)
  select i.id, auth.uid() from public.inbox_items i
   where private.is_member_of(i.organization_id) and (p_items is null or i.id = any (p_items))
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

create function public.unread_inbox_count() returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.inbox_items i
   where private.is_member_of(i.organization_id)
     and not exists (select 1 from public.inbox_reads r where r.item_id = i.id and r.user_id = auth.uid());
$$;

revoke all on function private.inbox_add(uuid, text, uuid, text, text), private.inbox_from_event(),
  public.mark_inbox_read(uuid[]), public.unread_inbox_count() from public, anon, authenticated;
grant execute on function public.mark_inbox_read(uuid[]), public.unread_inbox_count() to authenticated;
