-- EC-19 (extend one observation), protocol-breaking deviations (spec: Review and verification) and
-- Needs correction with field-level instructions (spec: Stage 2).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('real', '961', 'MFR-961');
select pg_temp.slice_fixture('real', '962', 'MFR-962');
insert into t values ('961.supervisor', pg_temp.create_user('supervisor@mfr-961.example.test'));
select pg_temp.add_member(pg_temp.id('961.supervisor'), pg_temp.id('961.org'), '{supervisor}');
insert into t values ('df_admin', pg_temp.create_user('df-admin-961@datafield.example.test'));
select pg_temp.add_member(pg_temp.id('df_admin'), pg_temp.id('df'), '{admin}');

create function pg_temp.produce(p text, p_values jsonb) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.id(p || '.owner'));
  perform pg_temp.accept(pg_temp.id(p || '.agreement'));
  perform public.commit_run(pg_temp.id(p || '.run'));
  perform pg_temp.act_as(pg_temp.id(p || '.operator'));
  perform public.acknowledge_guidelines(pg_temp.id(p || '.protocol'));
  perform public.log_production(pg_temp.id(p || '.run'), gen_random_uuid(), now() - interval '1 hour', p_values);
  reset role;
end $$;
-- 961: temperature well outside tolerance (a deviation with a note).
select pg_temp.produce('961', '{"temp": {"value": 40, "note": "Oven fault"}, "thickness": {"value": 100}}');
select pg_temp.produce('962', '{"temp": {"value": 25}, "thickness": {"value": 100}}');
insert into t select 'obs', id from public.observations where run_id = pg_temp.id('961.run') and kind = 'scheduled'
  order by day_offset limit 1;
insert into t select 'dev', id from public.deviations where run_id = pg_temp.id('961.run');

select plan(19);

-- EC-19: extend one observation, once, with a note.
select pg_temp.act_as(pg_temp.id('961.operator'));
select throws_ok($$select public.extend_observation(pg_temp.id('obs'), 2, 'Public holiday')$$, '42501', null,
  'an operator cannot extend an observation');
select pg_temp.act_as(pg_temp.id('962.owner'));
select throws_ok($$select public.extend_observation(pg_temp.id('obs'), 2, 'Public holiday')$$, '42501', null,
  'another company cannot extend it');
select pg_temp.act_as(pg_temp.id('961.supervisor'));
select throws_ok($$select public.extend_observation(pg_temp.id('obs'), 2, ' ')$$, '23514', null, 'a note is required');
select throws_ok($$select public.extend_observation(pg_temp.id('obs'), 8, 'Long holiday')$$, '23514', null,
  'at most 7 days');
reset role;
create temp table w as select window_end, late_until from public.observations where id = pg_temp.id('obs');
select pg_temp.act_as(pg_temp.id('961.supervisor'));
select lives_ok($$select public.extend_observation(pg_temp.id('obs'), 2, 'Public holiday on Monday')$$,
  'EC-19: the supervisor extends it by two days with a note');
reset role;
select is((select o.late_until - w.late_until from public.observations o, w where o.id = pg_temp.id('obs')),
  interval '2 days', 'its late limit moves by two days');
select is((select extension_note from public.observations where id = pg_temp.id('obs')), 'Public holiday on Monday',
  'the note is kept');
select pg_temp.act_as(pg_temp.id('df_admin'));
select throws_ok($$select public.extend_observation(pg_temp.id('obs'), 1, 'Again')$$, 'P0001',
  'this observation was already extended once', 'only once per observation');
reset role;

-- Protocol-breaking deviations: a designer, with a reason; the run becomes Invalid.
select is((select count(*)::int from public.deviations where id = pg_temp.id('dev')), 1, 'the out-of-tolerance value is a deviation');
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select throws_ok($$select public.mark_deviation_protocol_breaking(pg_temp.id('dev'), 'Wrong oven')$$, '42501', null,
  'a reviewer cannot mark a deviation protocol-breaking');
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_ok($$select public.mark_deviation_protocol_breaking(pg_temp.id('dev'), '')$$, '23514', null, 'a reason is required');
select lives_ok($$select public.mark_deviation_protocol_breaking(pg_temp.id('dev'), 'Cured at 40 °C: a different process')$$,
  'a designer marks it protocol-breaking');
reset role;
select is((select quality_status::text from public.runs where id = pg_temp.id('961.run')), 'invalid',
  'the run is Invalid for this design');
select is((select risk_weight from public.flags where run_id = pg_temp.id('961.run') and kind = 'protocol_breaking'), 5,
  'and carries a high-risk flag; the data itself is kept');

-- Needs correction with field-level instructions.
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select throws_ok(format($$select public.review_run(%L, 2, 'verified', 'failed', '',
  jsonb_build_array(jsonb_build_object('measurement_id', %L, 'instruction', 'Re-read the gauge')))$$,
  pg_temp.id('962.run'), (select id from public.measurements where run_id = pg_temp.id('962.run') limit 1)),
  '23514', 'field instructions go with Needs correction', 'instructions only go with Needs correction');
select throws_ok(format($$select public.review_run(%L, 2, 'needs_correction', null, 'See fields',
  jsonb_build_array(jsonb_build_object('measurement_id', %L, 'instruction', 'Wrong run')))$$,
  pg_temp.id('962.run'), (select id from public.measurements where run_id = pg_temp.id('961.run') limit 1)),
  '23514', null, 'an instruction must point at a value of this run');
select throws_ok(format($$select public.review_run(%L, 2, 'needs_correction', null, '')$$, pg_temp.id('962.run')),
  '23514', null, 'Needs correction without a note or field instructions is refused');
select lives_ok(format($$select public.review_run(%L, 2, 'needs_correction', null, '',
  jsonb_build_array(jsonb_build_object('measurement_id', %L, 'instruction', '  Thickness looks like mm, not µm  ')))$$,
  pg_temp.id('962.run'), (select m.id from public.measurements m join public.variables v on v.id = m.variable_id
                           where m.run_id = pg_temp.id('962.run') and v.key = 'thickness')),
  'Needs correction with an instruction on the thickness value');
reset role;
select is((select field_instructions -> 0 ->> 'instruction' from public.reviews where run_id = pg_temp.id('962.run')),
  'Thickness looks like mm, not µm', 'the instruction is stored with the review, trimmed');

select * from finish();
rollback;
