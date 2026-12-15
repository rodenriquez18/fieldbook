-- Supply requests, outbound shipments and the monthly log (decision 0006).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '901', 'MFR-901');
select pg_temp.slice_fixture('synthetic', '902', 'MFR-902');
-- Log production on 901 so its samples exist.
select pg_temp.act_as(pg_temp.id('901.owner'));
select pg_temp.accept(pg_temp.id('901.agreement'));
select public.commit_run(pg_temp.id('901.run'));
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(), '{"temp": {"value": 26}, "thickness": {"value": 104}}');
reset role;
insert into t select 'sample', id from public.samples where code = 'FB-901-R001-S01';

select plan(14);

-- ===================== Supply requests =====================
select pg_temp.act_as(pg_temp.id('901.operator'));
insert into t values ('req', public.request_supplies(pg_temp.id('901.org'),
  '{"item": "Test kit", "quantity": "2", "unit": "kit", "needed_by": "2026-12-20"}'));
select is((select status::text from public.supply_requests where id = pg_temp.id('req')), 'requested', 'an operator requests supplies');
select throws_like($$ select public.answer_supply_request(pg_temp.id('req'), 'approved', '{}') $$,
  '%only Tenkara designers or admins%', 'a manufacturer can''t approve its own request');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ select public.answer_supply_request(pg_temp.id('req'), 'shipped', '{}') $$,
  '%name the carrier%', 'shipping needs a carrier');
select lives_ok($$ select public.answer_supply_request(pg_temp.id('req'), 'shipped', '{"carrier": "DHL", "tracking_number": "JD0001"}') $$,
  'Tenkara ships the request with tracking');
select throws_like($$ select public.answer_supply_request(pg_temp.id('req'), 'declined', '{"response": "No"}') $$,
  '%can''t become%', 'a shipped request can''t be declined');
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
insert into t values ('own', public.record_material_receipt(pg_temp.id('901.org'),
  '{"source": "supplier", "supplier_name": "Chem Co", "material_name": "Resin", "lot_number": "R1", "quantity": "1", "unit": "kg", "received_on": "2026-12-01", "condition": "conforming"}'));
insert into t values ('kit', public.record_material_receipt(pg_temp.id('901.org'),
  '{"source": "tenkara", "material_name": "Test kit", "lot_number": "K-9", "quantity": "2", "unit": "kit", "received_on": "2026-12-02", "condition": "conforming"}'));
select throws_like($$ select public.mark_supply_delivered(pg_temp.id('req'), pg_temp.id('own')) $$,
  '%receipt of what Tenkara sent%', 'delivery links a receipt of Tenkara material');
select lives_ok($$ select public.mark_supply_delivered(pg_temp.id('req'), pg_temp.id('kit')) $$,
  'the operator marks it delivered with the receipt');
reset role;

-- ===================== Shipments =====================
select pg_temp.act_as(pg_temp.id('902.operator'));
select throws_like($$ select public.record_shipment(pg_temp.id('902.org'), '{"destination": "Tenkara lab", "carrier": "UPS"}', array[pg_temp.id('sample')]) $$,
  '%isn''t one of your company''s%', 'a company can''t ship another company''s sample');
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
insert into t values ('ship', public.record_shipment(pg_temp.id('901.org'),
  '{"destination": "Tenkara lab", "carrier": "UPS", "tracking_number": "1Z999", "shipped_on": "2026-12-03"}', array[pg_temp.id('sample')]));
select is((select count(*)::int from public.custody_events where sample_id = pg_temp.id('sample') and kind = 'shipped'), 1,
  'the sample gets a shipped custody event');
select throws_like($$ select public.receive_shipment(pg_temp.id('ship'), '2026-12-05') $$,
  '%only Tenkara%', 'the sender can''t mark its own shipment received');
reset role;
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select lives_ok($$ select public.receive_shipment(pg_temp.id('ship'), '2026-12-05') $$, 'Tenkara records the arrival');
reset role;

-- A lost sample can't be shipped.
update public.samples set status = 'lost', status_reason = 'Fell behind the oven', status_changed_at = now(), labelled_at = now()
 where id = pg_temp.id('sample');
select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.record_shipment(pg_temp.id('901.org'), '{"destination": "Lab", "carrier": "UPS"}', array[pg_temp.id('sample')]) $$,
  '%can''t be shipped%', 'a lost sample can''t be shipped');
reset role;

-- ===================== Monthly log =====================
select pg_temp.act_as(pg_temp.id('901.owner'));
select results_eq($$ select direction, what, condition from public.shipping_receiving_log(pg_temp.id('901.org'), '2026-12-01') $$,
  $$ values ('received', 'Resin', 'conforming'), ('received', 'Test kit', 'conforming'), ('shipped', 'Samples', 'received') $$,
  'the December log lists receipts and shipments in date order');
reset role;
select pg_temp.act_as(pg_temp.id('902.owner'));
select is((select count(*)::int from public.shipping_receiving_log(pg_temp.id('901.org'), '2026-12-01')), 0,
  'another company can''t read the log');
reset role;

select * from finish();
rollback;
