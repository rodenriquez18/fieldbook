-- Supervisor step (Rod: option A). With the step on, an operator's production log and check-ins wait
-- for the company's supervisor, who can fix a value, return the work with a note, or send it to
-- Tenkara; Tenkara can't review until then. Supervisors' and owners' own work isn't held, programs
-- without the step aren't affected, deadlines keep the operator's time, and a return is not a
-- correction.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '951', 'MFR-951');
select pg_temp.slice_fixture('synthetic', '952', 'MFR-952');
do $$
declare v uuid;
begin
  v := pg_temp.create_user('supervisor@mfr-951.example.test');
  perform pg_temp.add_member(v, pg_temp.id('951.org'), '{supervisor}');
  insert into t values ('951.supervisor', v);
end $$;
create function pg_temp.hold(p_kind text) returns uuid
language sql as $$
  select id from public.supervisor_holds where run_id = pg_temp.id('951.run') and kind = p_kind
$$;
create function pg_temp.hold_status(p_kind text) returns text
language sql as $$
  select status::text from public.supervisor_holds where run_id = pg_temp.id('951.run') and kind = p_kind
$$;
create function pg_temp.rev(p text) returns integer
language sql as $$ select revision from public.runs where id = pg_temp.id(p || '.run') $$;

select plan(24);

-- ===================== Turning it on =====================
select pg_temp.act_as(pg_temp.id('951.owner'));
select throws_like($$ select public.set_supervisor_review(pg_temp.id('951.program'), true) $$,
  '%only Datafield designers%', 'a manufacturer can''t switch the step itself');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select lives_ok($$ select public.set_supervisor_review(pg_temp.id('951.program'), true) $$,
  'a Tenkara designer turns the supervisor step on for a program');
reset role;

-- 951 (step on) and 952 (step off) accept, commit and produce, as their operators.
do $$
declare p text;
begin
  foreach p in array array['951', '952'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p || '.owner'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
    perform pg_temp.accept(pg_temp.id(p || '.agreement'));
    perform public.commit_run(pg_temp.id(p || '.run'));
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p || '.operator'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
    perform public.log_production(pg_temp.id(p || '.run'), gen_random_uuid(), now() - interval '1 hour',
      '{"temp": {"value": 25}, "thickness": {"value": 100}}');
  end loop;
end $$;
reset role;

select is(pg_temp.hold_status('production'), 'with_supervisor', 'the operator''s production log waits for the supervisor');
select is((select count(*)::int from public.supervisor_holds where run_id = pg_temp.id('952.run')), 0,
  'a program without the step goes straight to Tenkara');
select is((select count(*)::int from public.inbox_items where organization_id = pg_temp.id('951.org') and kind = 'supervisor_check'), 1,
  'the company is told something is waiting for a check');

-- ===================== Tenkara waits =====================
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select throws_like($$ select public.review_production(pg_temp.id('951.run'), pg_temp.rev('951'), 'Looks fine') $$,
  '%still with the company''s supervisor%', 'Tenkara can''t review production that is with the supervisor');
select lives_ok($$ select public.review_production(pg_temp.id('952.run'), pg_temp.rev('952'), 'Looks fine') $$,
  'without the step, production is reviewed as before');
reset role;

-- ===================== Who checks =====================
select pg_temp.act_as(pg_temp.id('951.operator'));
select throws_like($$ select public.release_to_tenkara(pg_temp.hold('production')) $$,
  '%only the company''s supervisor or owner%', 'an operator can''t send their own work past the supervisor');
reset role;
select pg_temp.act_as(pg_temp.id('952.owner'));
select throws_like($$ select public.release_to_tenkara(pg_temp.hold('production')) $$,
  '%submission not found%', 'another company can''t touch it');
select is((select count(*)::int from public.supervisor_holds where run_id = pg_temp.id('951.run')), 0,
  'and can''t see it');
reset role;

-- ===================== Return, fix, resend =====================
select pg_temp.act_as(pg_temp.id('951.supervisor'));
select throws_like($$ select public.return_to_operator(pg_temp.hold('production'), ' ') $$,
  '%say what the operator should fix%', 'a return needs a note');
select lives_ok($$ select public.return_to_operator(pg_temp.hold('production'), 'Thickness was measured before curing; measure again') $$,
  'the supervisor returns it with what to fix');
reset role;
select is(pg_temp.hold_status('production'), 'returned', 'it is back with the operator');
select is((select count(*)::int from public.inbox_items where organization_id = pg_temp.id('951.org') and kind = 'returned_by_supervisor'), 1,
  'the company is told it was returned');
select pg_temp.act_as(pg_temp.id('951.supervisor'));
select throws_like($$ select public.release_to_tenkara(pg_temp.hold('production')) $$,
  '%not waiting for a check%', 'a returned log can''t be sent until the operator sends it back');
reset role;
select pg_temp.act_as(pg_temp.id('951.operator'));
select lives_ok($$ select public.correct_measurement(
    (select m.id from public.measurements m join public.variables v on v.id = m.variable_id
      where m.run_id = pg_temp.id('951.run') and v.key = 'thickness' and m.superseded_by is null),
    '{"value": 104}', 'Measured again after curing') $$,
  'the operator fixes the value with a reason (the usual logged correction)');
select lives_ok($$ select public.resend_to_supervisor(pg_temp.hold('production')) $$,
  'and sends it back to the supervisor');
reset role;
select pg_temp.act_as(pg_temp.id('951.supervisor'));
select lives_ok($$ select public.release_to_tenkara(pg_temp.hold('production'), 'Checked against the batch sheet') $$,
  'the supervisor sends it to Tenkara');
reset role;
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select lives_ok($$ select public.review_production(pg_temp.id('951.run'), pg_temp.rev('951'), 'Values match') $$,
  'now Tenkara reviews it');
reset role;
select is((select count(*)::int from public.reviews where run_id = pg_temp.id('951.run') and decision = 'needs_correction'), 0,
  'a supervisor''s return is not a Tenkara correction (no late-delivery deduction for it)');
select ok((select produced_at < now() from public.runs where id = pg_temp.id('951.run')),
  'production keeps the operator''s time');

-- ===================== Check-ins =====================
select pg_temp.act_as(pg_temp.id('951.operator'));
select public.scan_sample('FB-951-R001-S01', 'camera');
select public.record_unscheduled_observation(
  (select id from public.samples where run_id = pg_temp.id('951.run') limit 1), gen_random_uuid(), 'camera',
  '{"rating": {"value": 3}}');
reset role;
select is((select count(*)::int from public.supervisor_holds where run_id = pg_temp.id('951.run') and kind = 'observation' and status = 'with_supervisor'), 1,
  'an operator''s check-in waits for the supervisor');
select pg_temp.act_as(pg_temp.id('951.supervisor'));
select public.scan_sample('FB-951-R001-S01', 'camera');
select public.record_unscheduled_observation(
  (select id from public.samples where run_id = pg_temp.id('951.run') limit 1), gen_random_uuid(), 'camera',
  '{"rating": {"value": 2}}');
reset role;
select is((select count(*)::int from public.supervisor_holds where run_id = pg_temp.id('951.run') and kind = 'observation'), 1,
  'a supervisor''s own check-in goes straight to Tenkara');

-- Only through the functions.
select pg_temp.act_as(pg_temp.id('951.supervisor'));
select throws_like($$ update public.supervisor_holds set status = 'released' $$, '%permission denied%',
  'holds change only through the supervisor''s actions');
reset role;

select * from finish();
rollback;
