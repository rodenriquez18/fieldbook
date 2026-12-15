-- Material receipts (decision 0006): the company records what arrived, from Tenkara or its own
-- supplier, with lot, quantity, expected and actual dates; non-conforming material needs a reason
-- and Tenkara records the resolution once; receipts are never edited and stay private to the company.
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

select plan(11);

select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.record_material_receipt(pg_temp.id('901.org'),
  '{"source": "supplier", "material_name": "Zelan R3", "lot_number": "L-1", "quantity": "25", "unit": "kg",
    "received_on": "2026-12-01", "condition": "conforming"}') $$,
  '%material_receipts_check%', 'a receipt from a supplier names the supplier');
select throws_like($$ select public.record_material_receipt(pg_temp.id('901.org'),
  '{"source": "tenkara", "material_name": "Kit A", "lot_number": "K-1", "quantity": "1", "unit": "kit",
    "received_on": "2026-12-01", "condition": "non_conforming"}') $$,
  '%material_receipts_check%', 'non-conforming material needs a reason');
select throws_like($$ select public.record_material_receipt(pg_temp.id('901.org'),
  '{"source": "tenkara", "material_name": "Kit A", "lot_number": "K-1", "quantity": "1", "unit": "kit",
    "received_on": "2999-01-01", "condition": "conforming"}') $$,
  '%not in the future%', 'a receipt can''t be dated in the future');
select throws_like($$ select public.record_material_receipt(pg_temp.id('901.org'),
  ('{"source": "tenkara", "material_name": "Kit A", "lot_number": "K-1", "quantity": "1", "unit": "kit",
    "received_on": "2026-12-01", "condition": "conforming", "program_id": "' || pg_temp.id('902.program') || '"}')::jsonb) $$,
  '%isn''t assigned%', 'a receipt can only be tied to the company''s own programs');
insert into t values ('good', public.record_material_receipt(pg_temp.id('901.org'),
  '{"source": "supplier", "supplier_name": "Synthetic Chem Co", "material_name": "Zelan R3", "lot_number": "L-1",
    "quantity": "25", "unit": "kg", "expected_on": "2026-11-28", "received_on": "2026-12-01", "condition": "conforming"}'));
insert into t values ('bad', public.record_material_receipt(pg_temp.id('901.org'),
  '{"source": "tenkara", "material_name": "Test kit", "lot_number": "K-7", "quantity": "2", "unit": "kit",
    "received_on": "2026-12-02", "condition": "non_conforming", "non_conforming_reason": "Two vials cracked in transit"}'));
select is((select count(*)::int from public.material_receipts), 2, 'an operator records two receipts');
select throws_like($$ select public.resolve_non_conforming(pg_temp.id('bad'), 'Replaced') $$,
  '%only Tenkara designers or admins%', 'a manufacturer can''t resolve its own non-conforming receipt');
reset role;

select pg_temp.act_as(pg_temp.id('df_designer'));
select lives_ok($$ select public.resolve_non_conforming(pg_temp.id('bad'), 'Replacement kit shipped on 2026-12-03') $$,
  'Tenkara records the resolution');
select throws_like($$ select public.resolve_non_conforming(pg_temp.id('bad'), 'Again') $$,
  '%no open non-conforming%', 'a resolution is recorded once');
select throws_like($$ select public.resolve_non_conforming(pg_temp.id('good'), 'Nothing to do') $$,
  '%no open non-conforming%', 'conforming material has nothing to resolve');
reset role;
select throws_like($$ update public.material_receipts set quantity = 30 where id = pg_temp.id('good') $$,
  '%never changed%', 'receipts are never edited');
select pg_temp.act_as(pg_temp.id('902.owner'));
select is((select count(*)::int from public.material_receipts), 0, 'another company sees none');
reset role;

select * from finish();
rollback;
