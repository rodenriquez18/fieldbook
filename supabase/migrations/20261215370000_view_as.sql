-- Demo-only role viewer (Rod, Dec 15: "see the view of other roles so we can review it").
-- On the demo site only (synthetic data), a Tenkara admin can switch into a ready-made synthetic
-- account for one role and see the app exactly as that role does, with the real permissions.
-- The switch itself is done by the web server with the service key; it refuses unless APP_ENV is
-- demo (or local) and the database holds no real program. Every switch is recorded here.
create table public.view_as_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles (id) on delete restrict,
  target_id uuid not null references public.profiles (id) on delete restrict,
  role public.app_role not null,
  created_at timestamptz not null default now()
);
create index view_as_events_created on public.view_as_events (created_at desc);
create function private.refuse_view_as_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'view_as_events is append-only' using errcode = 'insufficient_privilege';
end;
$$;
create trigger view_as_events_append_only before update or delete on public.view_as_events
  for each row execute function private.refuse_view_as_change();
revoke all on function private.refuse_view_as_change() from public, anon, authenticated;
alter table public.view_as_events enable row level security;
revoke all on public.view_as_events from anon, authenticated;
grant select on public.view_as_events to authenticated;
create policy view_as_events_select on public.view_as_events for select to authenticated
  using (private.is_datafield_admin());
