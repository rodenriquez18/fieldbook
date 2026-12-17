-- Tests per sample kind (Sam's process protocol; ADR 0009). A check-in can be for one sample kind
-- (tablets for storage testing at 3 months) or, as before, for every kind; production schedules
-- each sample's check-ins from its own kind; copies keep the link by name; the approval hash covers
-- it; a kind no check-in covers is a warning.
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

select plan(15);

-- The published version gets two more kinds; tablets have their own check-ins (set-up bypasses the lock).
alter table public.sample_groups disable trigger sample_groups_locked;
alter table public.observation_templates disable trigger observation_templates_locked;
insert into public.sample_groups (protocol_version_id, name, samples_per_run, container, storage)
values (pg_temp.id('901.protocol'), 'Granules', 1, 'Glass jar', ''),
       (pg_temp.id('901.protocol'), 'Tablets', 2, 'HDPE bottle', '25 °C / 60 % RH');
insert into t select 'tablets', id from public.sample_groups where protocol_version_id = pg_temp.id('901.protocol') and name = 'Tablets';
insert into t select 'other_group', id from public.sample_groups where protocol_version_id = pg_temp.id('902.protocol') limit 1;
insert into public.observation_templates (protocol_version_id, sample_group_id, day_offset, window_days, variable_keys)
values (pg_temp.id('901.protocol'), pg_temp.id('tablets'), 0, 0, '{rating}'),
       (pg_temp.id('901.protocol'), pg_temp.id('tablets'), 91, 7, '{rating}');

select lives_ok($$ insert into public.observation_templates (protocol_version_id, sample_group_id, day_offset, variable_keys)
                   values (pg_temp.id('901.protocol'), pg_temp.id('tablets'), 183, '{rating}') $$,
  'the same version can schedule a 6-month check-in for tablets only');
select throws_like($$ insert into public.observation_templates (protocol_version_id, sample_group_id, day_offset, variable_keys)
                      values (pg_temp.id('901.protocol'), pg_temp.id('tablets'), 0, '{rating}') $$,
  '%observation_templates_slot_key%', 'one check-in per kind and day');
select throws_like($$ insert into public.observation_templates (protocol_version_id, day_offset, variable_keys)
                      values (pg_temp.id('901.protocol'), 0, '{rating}') $$,
  '%observation_templates_slot_key%', 'and one check-in per day for every kind, as before');
select throws_like($$ insert into public.observation_templates (protocol_version_id, sample_group_id, day_offset, variable_keys)
                      values (pg_temp.id('901.protocol'), pg_temp.id('other_group'), 30, '{rating}') $$,
  '%belongs to another version%', 'a check-in can''t name another version''s sample kind');
select throws_like($$ insert into public.sample_groups (protocol_version_id, name, samples_per_run)
                      values (pg_temp.id('901.protocol'), 'Tablets', 1) $$,
  '%sample_groups_version_name_key%', 'sample kind names are unique within a version');
delete from public.observation_templates where protocol_version_id = pg_temp.id('901.protocol') and day_offset = 183;
alter table public.sample_groups enable trigger sample_groups_locked;
alter table public.observation_templates enable trigger observation_templates_locked;

-- ===================== Production schedules each sample from its own kind =====================
select pg_temp.act_as(pg_temp.id('901.owner'));
select pg_temp.accept(pg_temp.id('901.agreement'));
select public.commit_run(pg_temp.id('901.run'));
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
select lives_ok($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(),
    '{"temp": {"value": 25}, "thickness": {"value": 100}}') $$, 'production is logged');
reset role;
select results_eq($$ select g.name, count(distinct s.id)::int, count(o.id)::int,
                            array_agg(distinct o.day_offset order by o.day_offset)
                       from public.samples s join public.sample_groups g on g.id = s.sample_group_id
                       join public.observations o on o.sample_id = s.id
                      where s.run_id = pg_temp.id('901.run')
                      group by g.name order by g.name $$,
  $$ values ('Granules', 1, 2, '{0,7}'::int[]), ('Panel', 1, 2, '{0,7}'::int[]), ('Tablets', 2, 8, '{0,7,91}'::int[]) $$,
  'every kind gets the common check-ins; tablets also get their own (day 0 and month 3)');
select is((select count(*)::int from public.observations o join public.samples s on s.id = o.sample_id
            join public.sample_groups g on g.id = s.sample_group_id
            join public.observation_templates ot on ot.id = o.template_id
           where s.run_id = pg_temp.id('901.run') and g.name = 'Tablets' and ot.sample_group_id is not null
             and o.day_offset = 91
             and o.window_end - o.window_start = interval '15 days'), 2,
  'the month-3 check-in keeps its own window (± 7 days)');

-- ===================== Copies, approval, warnings =====================
select pg_temp.act_as(pg_temp.id('df_designer'));
insert into t values ('v2', public.create_protocol_version(pg_temp.id('901.program')));
select is((select count(*)::int from public.observation_templates ot join public.sample_groups g on g.id = ot.sample_group_id
            where ot.protocol_version_id = pg_temp.id('v2') and g.protocol_version_id = pg_temp.id('v2') and g.name = 'Tablets'), 2,
  'a new version links its check-ins to its own Tablets kind');
select is((select count(*)::int from public.observation_templates
            where protocol_version_id = pg_temp.id('v2') and sample_group_id is null), 2,
  'and keeps the check-ins for every kind');
reset role;
select is(private.significant_sha256(pg_temp.id('v2')), private.significant_sha256(pg_temp.id('901.protocol')),
  'a faithful copy hashes the same, so its approval carries the same meaning');
insert into t values ('hash_v2', md5(private.significant_sha256(pg_temp.id('v2')))::uuid);
select pg_temp.act_as(pg_temp.id('df_designer'));
update public.observation_templates set sample_group_id = null
 where protocol_version_id = pg_temp.id('v2') and day_offset = 91;
reset role;
select isnt(md5(private.significant_sha256(pg_temp.id('v2')))::uuid, pg_temp.id('hash_v2'),
  'changing which kind a check-in is for changes what the expert approves');
select pg_temp.act_as(pg_temp.id('df_designer'));
delete from public.observation_templates where protocol_version_id = pg_temp.id('v2') and sample_group_id is null;
select results_eq($$ select detail from public.design_warnings(pg_temp.id('v2')) where kind = 'sample_kind_untested' order by detail $$,
  $$ values ('Granules has no check-ins'), ('Panel has no check-ins') $$,
  'kinds no check-in covers are warned about');
reset role;

-- ===================== Who reads it =====================
select pg_temp.act_as(pg_temp.id('901.operator'));
select is((select count(*)::int from public.observation_templates where sample_group_id = pg_temp.id('tablets')), 2,
  'the assigned company reads its kinds'' check-ins');
reset role;
select pg_temp.act_as(pg_temp.id('902.operator'));
select is((select count(*)::int from public.observation_templates where sample_group_id = pg_temp.id('tablets')), 0,
  'another company reads none of them');
reset role;

select * from finish();
rollback;
