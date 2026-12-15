-- Materials, part 2 (decision 0006, Ben's "Request supplies from us", "Shipping details for
-- outbound samples" and "Monthly shipping and receiving logs").
--
-- * Supply requests: a company asks Tenkara for materials or kits, by when, for which program.
--   Tenkara approves or declines (with a reason), then records the shipment (carrier and
--   tracking). The company marks it delivered by recording the receipt, which links back.
-- * Shipments: the company records samples it sends out (to Tenkara or a lab): destination,
--   carrier, tracking and which samples. Each sample gets a "shipped" custody event. Tenkara
--   records when it arrived.
-- * Monthly log: one row per receipt or shipment, for a company and a month.

create type public.supply_request_status as enum ('requested', 'approved', 'declined', 'shipped', 'delivered');

create table public.supply_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  program_id uuid references public.programs (id) on delete restrict,
  item text not null check (length(btrim(item)) between 1 and 200),
  quantity numeric not null check (quantity > 0),
  unit text not null check (length(btrim(unit)) between 1 and 20),
  needed_by date,
  note text not null default '' check (length(note) <= 2000),
  status public.supply_request_status not null default 'requested',
  response text check (length(response) <= 2000),
  carrier text check (length(carrier) <= 120),
  tracking_number text check (length(tracking_number) <= 120),
  shipped_on date,
  receipt_id uuid references public.material_receipts (id) on delete restrict,
  requested_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default now(),
  check (status <> 'declined' or length(btrim(coalesce(response, ''))) > 0),
  check (status not in ('shipped', 'delivered') or shipped_on is not null),
  check ((status = 'delivered') = (receipt_id is not null))
);
create index supply_requests_org on public.supply_requests (organization_id, created_at desc);
create trigger audit_supply_requests after insert or update on public.supply_requests
  for each row execute function private.audit_row_change();
create trigger supply_requests_no_delete before delete on public.supply_requests
  for each row execute function private.refuse_change();

create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  destination text not null check (length(btrim(destination)) between 1 and 200),
  carrier text not null check (length(btrim(carrier)) between 1 and 120),
  tracking_number text not null default '' check (length(tracking_number) <= 120),
  shipped_on date not null,
  note text not null default '' check (length(note) <= 2000),
  received_on date,
  received_by uuid references public.profiles (id) on delete restrict,
  recorded_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  check ((received_on is null) = (received_by is null)),
  check (received_on is null or received_on >= shipped_on)
);
create index shipments_org on public.shipments (organization_id, shipped_on desc);
create trigger audit_shipments after insert or update on public.shipments
  for each row execute function private.audit_row_change();
create trigger shipments_no_delete before delete on public.shipments
  for each row execute function private.refuse_change();

create table public.shipment_samples (
  shipment_id uuid not null references public.shipments (id) on delete restrict,
  sample_id uuid not null references public.samples (id) on delete restrict,
  primary key (shipment_id, sample_id)
);
create trigger shipment_samples_append_only before update or delete on public.shipment_samples
  for each row execute function private.refuse_change();

alter table public.supply_requests enable row level security;
alter table public.shipments enable row level security;
alter table public.shipment_samples enable row level security;
create policy supply_requests_select on public.supply_requests for select to authenticated
  using (private.is_datafield_staff() or private.is_member_of(organization_id));
create policy shipments_select on public.shipments for select to authenticated
  using (private.is_datafield_staff() or private.is_member_of(organization_id));
create policy shipment_samples_select on public.shipment_samples for select to authenticated
  using (exists (select 1 from public.shipments s where s.id = shipment_id
                  and (private.is_datafield_staff() or private.is_member_of(s.organization_id))));
revoke all on public.supply_requests, public.shipments, public.shipment_samples from anon, authenticated;
grant select on public.supply_requests, public.shipments, public.shipment_samples to authenticated;

create function public.request_supplies(p_org uuid, p jsonb) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_program uuid := nullif(p ->> 'program_id', '')::uuid;
begin
  if not private.can_receive(p_org) then
    raise exception 'only people of the company request supplies' using errcode = 'insufficient_privilege';
  end if;
  if v_program is not null and not exists (
       select 1 from public.assignments a where a.program_id = v_program and a.organization_id = p_org) then
    raise exception 'your company isn''t assigned to this program' using errcode = 'check_violation';
  end if;
  insert into public.supply_requests (organization_id, program_id, item, quantity, unit, needed_by, note, requested_by)
  values (p_org, v_program, btrim(p ->> 'item'), (p ->> 'quantity')::numeric, btrim(p ->> 'unit'),
    nullif(p ->> 'needed_by', '')::date, coalesce(btrim(p ->> 'note'), ''), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- Tenkara moves a request forward: approved, declined (with a reason) or shipped (with tracking).
create function public.answer_supply_request(p_request uuid, p_status public.supply_request_status, p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.supply_requests;
begin
  if not (private.is_designer() or private.is_datafield_admin()) then
    raise exception 'only Tenkara designers or admins answer supply requests' using errcode = 'insufficient_privilege';
  end if;
  select * into r from public.supply_requests where id = p_request for update;
  if r.id is null then
    raise exception 'request not found' using errcode = 'no_data_found';
  end if;
  if not ((r.status = 'requested' and p_status in ('approved', 'declined', 'shipped'))
          or (r.status = 'approved' and p_status in ('declined', 'shipped'))) then
    raise exception 'a % request can''t become %', r.status, p_status using errcode = 'P0001';
  end if;
  if p_status = 'shipped' and length(btrim(coalesce(p ->> 'carrier', ''))) = 0 then
    raise exception 'name the carrier' using errcode = 'check_violation';
  end if;
  update public.supply_requests
     set status = p_status,
         response = coalesce(nullif(btrim(coalesce(p ->> 'response', '')), ''), response),
         carrier = case when p_status = 'shipped' then btrim(p ->> 'carrier') else carrier end,
         tracking_number = case when p_status = 'shipped' then coalesce(btrim(p ->> 'tracking_number'), '') else tracking_number end,
         shipped_on = case when p_status = 'shipped' then coalesce(nullif(p ->> 'shipped_on', '')::date, current_date) else shipped_on end,
         updated_at = now()
   where id = r.id;
end;
$$;

-- The company marks a shipped request delivered by linking the receipt it recorded.
create function public.mark_supply_delivered(p_request uuid, p_receipt uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.supply_requests;
begin
  select * into r from public.supply_requests where id = p_request for update;
  if r.id is null or not private.can_receive(r.organization_id) then
    raise exception 'request not found' using errcode = 'no_data_found';
  end if;
  if r.status <> 'shipped' then
    raise exception 'only a shipped request can be marked delivered' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.material_receipts m
                  where m.id = p_receipt and m.organization_id = r.organization_id and m.source = 'tenkara') then
    raise exception 'link the receipt of what Tenkara sent' using errcode = 'check_violation';
  end if;
  update public.supply_requests set status = 'delivered', receipt_id = p_receipt, updated_at = now() where id = r.id;
end;
$$;

-- Outbound samples. Every sample must belong to one of the company's runs.
create function public.record_shipment(p_org uuid, p jsonb, p_samples uuid[]) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_sample uuid;
begin
  if not private.can_receive(p_org) then
    raise exception 'only people of the company record shipments' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(cardinality(p_samples), 0) = 0 then
    raise exception 'choose the samples in the shipment' using errcode = 'check_violation';
  end if;
  if exists (select 1 from unnest(p_samples) x(id)
              where not exists (select 1 from public.samples s where s.id = x.id and private.run_org(s.run_id) = p_org)) then
    raise exception 'a sample in the shipment isn''t one of your company''s' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.samples s where s.id = any (p_samples)
              and s.status not in ('awaiting_label', 'active')) then
    raise exception 'a consumed, destroyed, lost or transferred sample can''t be shipped' using errcode = 'check_violation';
  end if;
  if nullif(p ->> 'shipped_on', '')::date > current_date then
    raise exception 'the shipping date can''t be in the future' using errcode = 'check_violation';
  end if;
  insert into public.shipments (organization_id, destination, carrier, tracking_number, shipped_on, note, recorded_by)
  values (p_org, btrim(p ->> 'destination'), btrim(p ->> 'carrier'), coalesce(btrim(p ->> 'tracking_number'), ''),
    coalesce(nullif(p ->> 'shipped_on', '')::date, current_date), coalesce(btrim(p ->> 'note'), ''), auth.uid())
  returning id into v_id;
  foreach v_sample in array p_samples loop
    insert into public.shipment_samples (shipment_id, sample_id) values (v_id, v_sample) on conflict do nothing;
    insert into public.custody_events (sample_id, kind, actor, note)
    values (v_sample, 'shipped', auth.uid(), concat_ws(' · ', btrim(p ->> 'destination'), btrim(p ->> 'carrier'),
      nullif(btrim(coalesce(p ->> 'tracking_number', '')), '')));
  end loop;
  return v_id;
end;
$$;

create function public.receive_shipment(p_shipment uuid, p_received_on date) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (private.is_datafield_staff()) then
    raise exception 'only Tenkara records that a shipment arrived' using errcode = 'insufficient_privilege';
  end if;
  update public.shipments set received_on = coalesce(p_received_on, current_date), received_by = auth.uid()
   where id = p_shipment and received_on is null;
  if not found then
    raise exception 'shipment not found or already received' using errcode = 'no_data_found';
  end if;
end;
$$;

-- One company's receipts and shipments in one month, for the monthly log.
create function public.shipping_receiving_log(p_org uuid, p_month date)
returns table (direction text, happened_on date, what text, lot_or_samples text, quantity text,
               counterpart text, carrier text, tracking text, condition text)
language sql
stable
security definer
set search_path = ''
as $$
  select * from (
    select 'received'::text, m.received_on, m.material_name, m.lot_number, m.quantity::text || ' ' || m.unit,
           case when m.source = 'tenkara' then 'Tenkara' else m.supplier_name end, null::text, null::text,
           m.condition::text
      from public.material_receipts m
     where m.organization_id = p_org
       and m.received_on >= date_trunc('month', p_month)::date
       and m.received_on < (date_trunc('month', p_month) + interval '1 month')::date
    union all
    select 'shipped', s.shipped_on, 'Samples',
           (select string_agg(x.code, ' ' order by x.code) from public.shipment_samples ss
              join public.samples x on x.id = ss.sample_id where ss.shipment_id = s.id),
           (select count(*)::text from public.shipment_samples ss where ss.shipment_id = s.id) || ' samples',
           s.destination, s.carrier, s.tracking_number, case when s.received_on is null then 'in transit' else 'received' end
      from public.shipments s
     where s.organization_id = p_org
       and s.shipped_on >= date_trunc('month', p_month)::date
       and s.shipped_on < (date_trunc('month', p_month) + interval '1 month')::date
  ) x
  where private.is_datafield_staff() or private.is_member_of(p_org)
  order by 2, 1;
$$;

revoke all on function public.request_supplies(uuid, jsonb),
  public.answer_supply_request(uuid, public.supply_request_status, jsonb),
  public.mark_supply_delivered(uuid, uuid), public.record_shipment(uuid, jsonb, uuid[]),
  public.receive_shipment(uuid, date), public.shipping_receiving_log(uuid, date) from public, anon, authenticated;
grant execute on function public.request_supplies(uuid, jsonb),
  public.answer_supply_request(uuid, public.supply_request_status, jsonb),
  public.mark_supply_delivered(uuid, uuid), public.record_shipment(uuid, jsonb, uuid[]),
  public.receive_shipment(uuid, date), public.shipping_receiving_log(uuid, date) to authenticated;
