-- SOP library (decision 0006): Tenkara publishes versioned SOPs; partners read and acknowledge the
-- latest version; a new version asks again; managers see their people's acknowledgements.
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

create function pg_temp.publish(p_name text) returns uuid
language plpgsql as $$
declare
  v uuid := (public.register_sop('sop-001', 'Sample labelling', 'How to label', current_date, 'sop.pdf', 1000,
    md5(p_name) || md5(p_name)) ->> 'id')::uuid;
begin
  insert into t values (p_name, v);
  return v;
end $$;

select plan(10);

select pg_temp.act_as(pg_temp.id('901.owner'));
select throws_like($$ select pg_temp.publish('nope') $$, '%only Tenkara designers or admins%',
  'a manufacturer can''t publish SOPs');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select pg_temp.publish('v1');
select is((select code || ' v' || version from public.sops where id = pg_temp.id('v1')), 'SOP-001 v1',
  'the code is upper-cased and the first version is 1');
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
select is((select count(*)::int from public.sops), 0, 'an SOP whose file hasn''t arrived isn''t shown to partners');
reset role;
insert into storage.objects (bucket_id, name, metadata)
select 'sops', storage_path, jsonb_build_object('size', byte_size) from public.sops;
select pg_temp.act_as(pg_temp.id('df_designer'));
select public.confirm_sop(pg_temp.id('v1'));
reset role;

select pg_temp.act_as(pg_temp.id('901.operator'));
select isnt(public.acknowledge_sop(pg_temp.id('v1')), null, 'an operator acknowledges the SOP');
reset role;
select pg_temp.act_as(pg_temp.id('901.owner'));
select is((select count(*)::int from public.sop_acknowledgements where sop_id = pg_temp.id('v1')), 1,
  'the owner sees their operator''s acknowledgement');
reset role;
select pg_temp.act_as(pg_temp.id('902.owner'));
select is((select count(*)::int from public.sop_acknowledgements), 0, 'another company''s owner doesn''t');
reset role;

-- Version 2 supersedes version 1.
select pg_temp.act_as(pg_temp.id('df_designer'));
select pg_temp.publish('v2');
select is((select version from public.sops where id = pg_temp.id('v2')), 2, 'the next version is 2');
reset role;
insert into storage.objects (bucket_id, name, metadata)
select 'sops', storage_path, jsonb_build_object('size', byte_size) from public.sops where id = pg_temp.id('v2');
select pg_temp.act_as(pg_temp.id('df_designer'));
select public.confirm_sop(pg_temp.id('v2'));
reset role;
select pg_temp.act_as(pg_temp.id('901.owner'));
select throws_like($$ select public.acknowledge_sop(pg_temp.id('v1')) $$, '%newer version%',
  'only the latest version can be acknowledged');
select lives_ok($$ select public.acknowledge_sop(pg_temp.id('v2')) $$, 'the latest version is acknowledged');
reset role;
select throws_like($$ update public.sops set title = 'x' where id = pg_temp.id('v2') $$, '%never changed%',
  'a published SOP is never changed');

select * from finish();
rollback;
