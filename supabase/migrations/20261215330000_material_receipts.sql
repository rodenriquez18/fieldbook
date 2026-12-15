-- Materials, part 1 (decision 0006, Ben's "Inbound material lead times and receipts, and flagging
-- damaged materials as non-conforming"; Rod: supplies come from Tenkara and from the company's own
-- suppliers).
--
-- A receipt records what arrived: the material, its lot, quantity and unit, who sent it, when it
-- was expected and when it arrived (so lead times are visible), and whether it conforms. Damaged or
-- wrong material is recorded as non-conforming with a reason; Tenkara records the resolution once.
-- A certificate of analysis, packing slip or photos can be attached. Receipt lots are what later
-- batch sheets cite, so lineage from receipt to run is traceable (decision 0006, section 1).
-- Receipts are never edited.

create type public.material_source as enum ('tenkara', 'supplier');
create type public.material_condition as enum ('conforming', 'non_conforming');

create table public.material_receipts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  program_id uuid references public.programs (id) on delete restrict,
  source public.material_source not null,
  supplier_name text not null default '' check (length(supplier_name) <= 200),
  material_name text not null check (length(btrim(material_name)) between 1 and 200),
  lot_number text not null check (length(btrim(lot_number)) between 1 and 120),
  quantity numeric not null check (quantity > 0),
  unit text not null check (length(btrim(unit)) between 1 and 20),
  ordered_on date,
  expected_on date,
  received_on date not null,
  condition public.material_condition not null,
  non_conforming_reason text check (length(non_conforming_reason) <= 2000),
  resolution text check (length(resolution) <= 2000),
  resolved_by uuid references public.profiles (id) on delete restrict,
  resolved_at timestamptz,
  recorded_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  check (source = 'tenkara' or length(btrim(supplier_name)) > 0),
  check ((condition = 'non_conforming') = (length(btrim(coalesce(non_conforming_reason, ''))) > 0)),
  check ((resolved_at is null) = (resolution is null) and (resolved_at is null) = (resolved_by is null)),
  check (resolved_at is null or condition = 'non_conforming'),
  check (ordered_on is null or received_on >= ordered_on)
);
create index material_receipts_org on public.material_receipts (organization_id, received_on desc);
create index material_receipts_lot on public.material_receipts (organization_id, lower(lot_number));

-- Only the resolution of a non-conforming receipt is ever filled in, once.
create function private.material_receipts_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or old.resolved_at is not null
     or (to_jsonb(new) - 'resolution' - 'resolved_by' - 'resolved_at')
        is distinct from (to_jsonb(old) - 'resolution' - 'resolved_by' - 'resolved_at') then
    raise exception 'a receipt is never changed; record a new one' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger material_receipts_guard before update or delete on public.material_receipts
  for each row execute function private.material_receipts_guard();
create trigger audit_material_receipts after insert or update on public.material_receipts
  for each row execute function private.audit_row_change();

create type public.receipt_file_kind as enum ('coa', 'packing_slip', 'photo', 'other');
create table public.material_receipt_files (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references public.material_receipts (id) on delete restrict,
  kind public.receipt_file_kind not null,
  storage_path text not null unique,
  file_name text not null check (length(btrim(file_name)) between 1 and 200),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  byte_size bigint not null check (byte_size between 1 and 52428800),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  received_at timestamptz,
  uploaded_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now()
);
create index material_receipt_files_receipt on public.material_receipt_files (receipt_id);
create function private.material_receipt_files_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or old.received_at is not null
     or (to_jsonb(new) - 'received_at') is distinct from (to_jsonb(old) - 'received_at') then
    raise exception 'receipt files are never changed' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger material_receipt_files_guard before update or delete on public.material_receipt_files
  for each row execute function private.material_receipt_files_guard();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipt-files', 'receipt-files', false, 52428800, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

alter table public.material_receipts enable row level security;
alter table public.material_receipt_files enable row level security;
create policy material_receipts_select on public.material_receipts for select to authenticated
  using (private.is_datafield_staff() or private.is_member_of(organization_id));
create policy material_receipt_files_select on public.material_receipt_files for select to authenticated
  using (exists (select 1 from public.material_receipts r where r.id = receipt_id
                  and (private.is_datafield_staff() or private.is_member_of(r.organization_id))));
revoke all on public.material_receipts, public.material_receipt_files from anon, authenticated;
grant select on public.material_receipts, public.material_receipt_files to authenticated;

-- Anyone who works for the company receives goods: owner, supervisor or operator.
create function private.can_receive(p_org uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.has_role(p_org, 'company_owner') or private.has_role(p_org, 'supervisor')
                  or private.has_role(p_org, 'operator'), false);
$$;

create function public.record_material_receipt(p_org uuid, p jsonb) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_program uuid := nullif(p ->> 'program_id', '')::uuid;
  v_received date := nullif(p ->> 'received_on', '')::date;
begin
  if not private.can_receive(p_org) then
    raise exception 'only people of the company record receipts' using errcode = 'insufficient_privilege';
  end if;
  if v_program is not null and not exists (
       select 1 from public.assignments a where a.program_id = v_program and a.organization_id = p_org) then
    raise exception 'your company isn''t assigned to this program' using errcode = 'check_violation';
  end if;
  if v_received is null or v_received > current_date then
    raise exception 'give the date it arrived (not in the future)' using errcode = 'check_violation';
  end if;
  insert into public.material_receipts (organization_id, program_id, source, supplier_name, material_name, lot_number,
    quantity, unit, ordered_on, expected_on, received_on, condition, non_conforming_reason, recorded_by)
  values (p_org, v_program, (p ->> 'source')::public.material_source, coalesce(btrim(p ->> 'supplier_name'), ''),
    btrim(p ->> 'material_name'), btrim(p ->> 'lot_number'), (p ->> 'quantity')::numeric, btrim(p ->> 'unit'),
    nullif(p ->> 'ordered_on', '')::date, nullif(p ->> 'expected_on', '')::date, v_received,
    (p ->> 'condition')::public.material_condition, nullif(btrim(coalesce(p ->> 'non_conforming_reason', '')), ''),
    auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

create function public.resolve_non_conforming(p_receipt uuid, p_resolution text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (private.is_designer() or private.is_datafield_admin()) then
    raise exception 'only Tenkara designers or admins resolve non-conforming material' using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_resolution, ''))) = 0 then
    raise exception 'say how it was resolved (replaced, accepted with a deviation, returned...)' using errcode = 'check_violation';
  end if;
  update public.material_receipts
     set resolution = btrim(p_resolution), resolved_by = auth.uid(), resolved_at = now()
   where id = p_receipt and condition = 'non_conforming' and resolved_at is null;
  if not found then
    raise exception 'no open non-conforming receipt found' using errcode = 'no_data_found';
  end if;
end;
$$;

create function public.register_receipt_file(p_receipt uuid, p_kind public.receipt_file_kind, p_file_name text,
  p_mime_type text, p_byte_size bigint, p_sha256 text) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.material_receipts;
  v_id uuid;
  v_path text;
begin
  select * into r from public.material_receipts where id = p_receipt;
  if r.id is null or not private.can_receive(r.organization_id) then
    raise exception 'receipt not found' using errcode = 'no_data_found';
  end if;
  v_path := r.organization_id::text || '/' || gen_random_uuid()::text;
  insert into public.material_receipt_files (receipt_id, kind, storage_path, file_name, mime_type, byte_size, sha256, uploaded_by)
  values (p_receipt, p_kind, v_path, left(btrim(coalesce(p_file_name, 'file')), 200), p_mime_type, p_byte_size,
    lower(p_sha256), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'path', v_path);
end;
$$;

create function public.confirm_receipt_file(p_file uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.material_receipt_files;
  v_org uuid;
  v_size bigint;
begin
  select * into f from public.material_receipt_files where id = p_file for update;
  select organization_id into v_org from public.material_receipts where id = f.receipt_id;
  if f.id is null or not private.can_receive(v_org) then
    raise exception 'file not found' using errcode = 'no_data_found';
  end if;
  if f.received_at is not null then
    return f.received_at;
  end if;
  select (o.metadata ->> 'size')::bigint into v_size
    from storage.objects o where o.bucket_id = 'receipt-files' and o.name = f.storage_path;
  if v_size is null or v_size <> f.byte_size then
    raise exception 'the file has not arrived yet' using errcode = 'P0001';
  end if;
  update public.material_receipt_files set received_at = now() where id = f.id;
  return now();
end;
$$;

revoke all on function private.material_receipts_guard(), private.material_receipt_files_guard(),
  private.can_receive(uuid), public.record_material_receipt(uuid, jsonb), public.resolve_non_conforming(uuid, text),
  public.register_receipt_file(uuid, public.receipt_file_kind, text, text, bigint, text),
  public.confirm_receipt_file(uuid) from public, anon, authenticated;
grant execute on function public.record_material_receipt(uuid, jsonb), public.resolve_non_conforming(uuid, text),
  public.register_receipt_file(uuid, public.receipt_file_kind, text, text, bigint, text),
  public.confirm_receipt_file(uuid) to authenticated;
