-- The wet granulation template from Sam's example protocol (ADR 0009): a designer creates a program
-- from it and gets a complete draft (every field, step, ingredient, sample kind and check-in), with
-- no design errors; check-ins are linked to their own sample kinds; it stays a draft that needs the
-- usual approval.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();

select plan(11);
-- Shipped by its migration (the shared reset keeps templates without a creator).

select pg_temp.act_as(pg_temp.id('df_designer'));
insert into t select 'tpl', id from public.program_templates
 where name = 'Wet granulation: chewable antacid tablet (Sam''s example, estimates)';
select isnt(pg_temp.id('tpl'), null::uuid, 'the template is there for Tenkara designers');
insert into t values ('program', public.create_program('Chewable antacid (synthetic test)', 'synthetic', pg_temp.id('tpl')));
insert into t select 'v1', id from public.protocol_versions where program_id = pg_temp.id('program');
select results_eq($$ select (select count(*)::int from public.variables where protocol_version_id = pg_temp.id('v1')),
                            (select count(*)::int from public.design_conditions where protocol_version_id = pg_temp.id('v1')),
                            (select count(*)::int from public.sample_groups where protocol_version_id = pg_temp.id('v1')),
                            (select count(*)::int from public.observation_templates where protocol_version_id = pg_temp.id('v1')),
                            (select count(*)::int from public.formula_ingredients where protocol_version_id = pg_temp.id('v1')),
                            (select count(*)::int from public.process_steps where protocol_version_id = pg_temp.id('v1')) $$,
  $$ values (25, 5, 6, 14, 11, 15) $$,
  'the draft has every field, setting, sample kind, check-in, ingredient and step');
select is((select count(*)::int from public.observation_templates
            where protocol_version_id = pg_temp.id('v1') and sample_group_id is null), 0,
  'every check-in is linked to its own sample kind');
select results_eq($$ select array_agg(ot.day_offset order by ot.day_offset)
                       from public.observation_templates ot join public.sample_groups g on g.id = ot.sample_group_id
                      where ot.protocol_version_id = pg_temp.id('v1') and g.name = 'Tablets for long storage testing' $$,
  $$ values ('{0,91,183,274,365,548,730}'::int[]) $$, 'long storage is tested at 0 to 24 months');
select results_eq($$ select title, variable_keys from public.process_steps
                      where protocol_version_id = pg_temp.id('v1') and step_number = 7 $$,
  $$ values ('Hand squeeze call', '{squeeze_done,squeeze_felt,squeeze_sure}'::text[]) $$,
  'the hand squeeze call is recorded at its own step');
select results_eq($$ select title, photo_required, video_required from public.process_steps
                      where protocol_version_id = pg_temp.id('v1') and (photo_required or video_required)
                      order by step_number $$,
  $$ values ('Log the materials', true, false), ('Weigh', true, false), ('Hand squeeze call', true, true) $$,
  'the label and scale photos, and the photo and video at the hand squeeze call');
select is((select count(*)::int from public.variables where protocol_version_id = pg_temp.id('v1') and role = 'judgment'), 4,
  'four judgment fields: the call, what was felt, how sure, and the taster''s rating');
reset role;
select is(private.design_errors(pg_temp.id('v1')), null, 'the draft has no design errors');
select pg_temp.act_as(pg_temp.id('df_designer'));
select is((select count(*)::int from public.design_warnings(pg_temp.id('v1'))
            where kind in ('judgment_without_moment', 'sample_kind_untested', 'unobserved_outcome')), 0,
  'every judgment has its moment, every kind is tested, every outcome is measured');
select is((select status::text from public.protocol_versions where id = pg_temp.id('v1')), 'draft',
  'it is a draft: approval and locking work as for any design');
select alike((select string_agg(body, ' ') from public.guidelines where protocol_version_id = pg_temp.id('v1')),
  '%estimates%expert%', 'the guidelines say the values are estimates that need an expert''s check');
reset role;

select * from finish();
rollback;
