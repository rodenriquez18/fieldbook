-- Equipment documents (decision 0006): manuals and IQ/OQ/PQ records per machine, uploaded by the
-- company's managers or Tenkara designers, confirmed on arrival, never edited, private to the company.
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
select pg_temp.act_as(pg_temp.id('901.owner'));
insert into t values ('mixer', public.save_equipment(pg_temp.id('901.org'), null, '{"name": "Mixer A"}'));
reset role;

select plan(9);

select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.register_equipment_document(pg_temp.id('mixer'), 'manual', 'Manual', null, 'm.pdf', 'application/pdf', 1000, repeat('a', 64)) $$,
  '%equipment not found%', 'an operator can''t upload equipment documents');
reset role;
select pg_temp.act_as(pg_temp.id('901.owner'));
select throws_like($$ select public.register_equipment_document(pg_temp.id('mixer'), 'iq', 'Installation', null, 'iq.pdf', 'application/pdf', 1000, repeat('a', 64)) $$,
  '%equipment_documents_check%', 'an IQ/OQ/PQ record needs the date it was done');
select throws_like($$ select public.register_equipment_document(pg_temp.id('mixer'), 'oq', 'Operational', '2999-01-01', 'oq.pdf', 'application/pdf', 1000, repeat('a', 64)) $$,
  '%future%', 'nor a future date');
insert into t values ('manual', (public.register_equipment_document(pg_temp.id('mixer'), 'manual', 'Operating manual', null,
  'manual.pdf', 'application/pdf', 1000, repeat('a', 64)) ->> 'id')::uuid);
insert into t values ('iq', (public.register_equipment_document(pg_temp.id('mixer'), 'iq', 'Installation qualification', '2026-11-30',
  'iq.pdf', 'application/pdf', 2000, repeat('b', 64)) ->> 'id')::uuid);
select throws_like($$ select public.confirm_equipment_document(pg_temp.id('manual')) $$, '%not arrived%',
  'a document is confirmed only once the file has arrived');
reset role;
insert into storage.objects (bucket_id, name, metadata)
select 'equipment-documents', storage_path, jsonb_build_object('size', byte_size) from public.equipment_documents;
select pg_temp.act_as(pg_temp.id('901.owner'));
select isnt(public.confirm_equipment_document(pg_temp.id('manual')), null, 'the manual is confirmed');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select isnt(public.confirm_equipment_document(pg_temp.id('iq')), null, 'a designer can confirm too');
reset role;
select throws_like($$ update public.equipment_documents set title = 'Other' where id = pg_temp.id('manual') $$,
  '%never changed%', 'documents are never edited');
select pg_temp.act_as(pg_temp.id('901.operator'));
select is((select count(*)::int from public.equipment_documents where received_at is not null), 2,
  'the company''s people can read its equipment documents');
reset role;
select pg_temp.act_as(pg_temp.id('902.owner'));
select is((select count(*)::int from public.equipment_documents), 0, 'another company sees none');
reset role;

select * from finish();
rollback;
