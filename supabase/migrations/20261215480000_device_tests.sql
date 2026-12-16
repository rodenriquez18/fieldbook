-- The device and connectivity test (spec: Manufacturer qualification, "Device and connectivity check
-- passed: test capture and upload from the actual work areas"). Until now the check was a form the
-- owner ticked. Now anyone in the company can run a real test on their phone where they stand: the
-- app opens the camera and checks a picture's quality, then uploads 1 MB and times it. Each result
-- is kept (append-only) with the area, the device and the measurements, and the owner's device check
-- shows them and pre-ticks "test capture" and "test upload" from passing tests. The qualification
-- rule itself is unchanged.

create table public.device_tests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  area text not null check (area in ('production', 'storage', 'other')),
  area_label text not null default '' check (length(area_label) <= 120),
  device text not null check (length(device) between 1 and 200),
  camera_ok boolean not null,
  photo_quality jsonb not null default '{}',
  upload_ok boolean not null,
  upload_kbps integer check (upload_kbps >= 0),
  latency_ms integer check (latency_ms >= 0),
  tested_by uuid not null references public.profiles (id) on delete restrict,
  tested_at timestamptz not null default now(),
  check (area <> 'other' or length(btrim(area_label)) > 0)
);
create index device_tests_org on public.device_tests (organization_id, tested_at desc);
create trigger device_tests_append_only before update or delete on public.device_tests
  for each row execute function private.refuse_change();
create trigger audit_device_tests after insert on public.device_tests
  for each row execute function private.audit_row_change();

alter table public.device_tests enable row level security;
create policy device_tests_select on public.device_tests for select to authenticated
  using (private.is_datafield_staff() or private.is_member_of(organization_id));
revoke all on public.device_tests from anon, authenticated;
grant select on public.device_tests to authenticated;

-- Any member of the company who records work (owner, supervisor, operator) records a test.
create function public.record_device_test(p_org uuid, p jsonb) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not (private.has_role(p_org, 'company_owner') or private.has_role(p_org, 'supervisor')
          or private.has_role(p_org, 'operator')) then
    raise exception 'only people of this company record its device tests' using errcode = 'insufficient_privilege';
  end if;
  insert into public.device_tests (organization_id, area, area_label, device, camera_ok, photo_quality,
    upload_ok, upload_kbps, latency_ms, tested_by)
  values (p_org, p ->> 'area', coalesce(btrim(p ->> 'area_label'), ''), left(btrim(coalesce(p ->> 'device', '')), 200),
    coalesce((p ->> 'camera_ok')::boolean, false),
    case when jsonb_typeof(p -> 'photo_quality') = 'object' then p -> 'photo_quality' else '{}'::jsonb end,
    coalesce((p ->> 'upload_ok')::boolean, false), nullif(p ->> 'upload_kbps', '')::integer,
    nullif(p ->> 'latency_ms', '')::integer, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.record_device_test(uuid, jsonb) from public, anon;
grant execute on function public.record_device_test(uuid, jsonb) to authenticated;
