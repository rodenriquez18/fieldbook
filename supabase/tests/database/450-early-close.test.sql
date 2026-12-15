-- Early close (spec: Payments > Early close; EC-36; Rod: B). A Tenkara admin closes one
-- manufacturer's assignment early: observations due after the close date become not applicable,
-- runs not produced are closed and never start, the manufacturer is told, and once every run is
-- settled the earnings become payable less the deposit. Pay never depends on the outcome.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
insert into t values ('df_admin', pg_temp.create_user('df-admin@datafield.example.test'));
select pg_temp.add_member(pg_temp.id('df_admin'), pg_temp.id('df'), '{admin}');
insert into public.expert_profiles (user_id, qualifications, synthetic)
  values (pg_temp.id('df_expert'), 'Synthetic test expert', true);
select pg_temp.slice_fixture('real', '911', 'MFR-911');
update public.agreements set deposit_minor = 20000 where id = pg_temp.id('911.agreement');

-- Run 1 is produced today; run 2 is committed but not produced; run 3 is planned.
with x as (
  insert into public.runs (program_id, protocol_version_id, design_condition_id, assignment_id, run_number)
  values (pg_temp.id('911.program'), pg_temp.id('911.protocol'), pg_temp.id('911.condition'), pg_temp.id('911.assignment'), 2)
  returning id)
insert into t select '911.run2', id from x;
with x as (
  insert into public.runs (program_id, protocol_version_id, design_condition_id, assignment_id, run_number)
  values (pg_temp.id('911.program'), pg_temp.id('911.protocol'), pg_temp.id('911.condition'), pg_temp.id('911.assignment'), 3)
  returning id)
insert into t select '911.run3', id from x;
select pg_temp.act_as(pg_temp.id('911.owner'));
select pg_temp.accept(pg_temp.id('911.agreement'));
select public.commit_run(pg_temp.id('911.run'));
select public.commit_run(pg_temp.id('911.run2'));
reset role;
select pg_temp.act_as(pg_temp.id('911.operator'));
select public.log_production(pg_temp.id('911.run'), gen_random_uuid(), now(),
  '{"temp": {"value": 25}, "thickness": {"value": 100}}');
reset role;

create function pg_temp.payable() returns bigint language sql as $$
  select coalesce(sum(amount_minor), 0)::bigint from public.ledger_entries
   where assignment_id = pg_temp.id('911.assignment')
     and (kind = 'payable' or (kind = 'void' and idempotency_key like 'void:payable:%'))
$$;

select plan(18);

-- ===================== Who and what =====================
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ select public.close_assignment_early(pg_temp.id('911.assignment'), current_date, 'Budget cut') $$,
  '%only Tenkara admins%', 'only a Tenkara admin closes a program early');
reset role;
select pg_temp.act_as(pg_temp.id('911.owner'));
select throws_like($$ select public.close_assignment_early(pg_temp.id('911.assignment'), current_date, 'x') $$,
  '%only Tenkara admins%', 'a manufacturer can''t close its own assignment');
reset role;
select pg_temp.act_as(pg_temp.id('df_admin'));
select throws_like($$ select public.close_assignment_early(pg_temp.id('911.assignment'), current_date, ' ') $$,
  '%reason%', 'closing early needs a reason');
select throws_like($$ select public.close_assignment_early(pg_temp.id('911.assignment'), current_date + 30, 'Budget cut') $$,
  '%today or earlier%', 'the close date can''t be in the future');
select is(public.close_assignment_early(pg_temp.id('911.assignment'), (now() at time zone 'Asia/Manila')::date, 'Buyer withdrew'),
  '{"runs_closed": 2, "observations_not_applicable": 2}'::jsonb,
  'the admin closes early: runs not produced are closed, observations due later are not applicable');
select throws_like($$ select public.close_assignment_early(pg_temp.id('911.assignment'), current_date, 'Again') $$,
  '%already closed early%', 'an assignment is closed early once');
reset role;

-- ===================== Effects =====================
select results_eq($$ select run_number, closed_early_at is not null from public.runs
                      where assignment_id = pg_temp.id('911.assignment') order by run_number $$,
  $$ values (1, false), (2, true), (3, true) $$, 'the produced run goes on; the others are closed');
select is((select count(*)::int from public.observations where run_id = pg_temp.id('911.run') and status = 'not_applicable'), 2,
  'Rod''s rule B: observations due after the close date never count against the manufacturer');
select throws_like($$ update public.runs set stage = 'produced', produced_at = now() where id = pg_temp.id('911.run2') $$,
  '%closed early%', 'a closed run never starts again');
select pg_temp.act_as(pg_temp.id('911.owner'));
select throws_like($$ select public.commit_run(pg_temp.id('911.run3')) $$,
  '%closed early%', 'a planned run of a closed assignment can''t be committed');
select results_eq($$ select closed_early_reason, closed_early_on is not null from public.assignments where id = pg_temp.id('911.assignment') $$,
  $$ values ('Buyer withdrew', true) $$, 'the manufacturer sees the close date and the reason');
select is((select kind from public.inbox_items where organization_id = pg_temp.id('911.org') and kind = 'program_closed_early'),
  'program_closed_early', 'and finds it in the inbox');
reset role;
select is(pg_temp.payable(), 20000::bigint, 'before the last run settles, only the deposit is payable');

-- ===================== Settlement =====================
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select public.review_run(pg_temp.id('911.run'), (select revision from public.runs where id = pg_temp.id('911.run')), 'verified', 'failed', '');
reset role;
select pg_temp.act_as(pg_temp.id('df_expert'));
select public.expert_verify_run(pg_temp.id('911.run'), (select revision from public.runs where id = pg_temp.id('911.run')), 'verified', 'failed');
reset role;
select is((select quality_status::text from public.runs where id = pg_temp.id('911.run')), 'verified',
  'with the later observations not applicable, the run is verified, not incomplete');
select is((select coalesce(sum(amount_minor), 0)::bigint from public.ledger_entries
            where assignment_id = pg_temp.id('911.assignment') and kind = 'earned'), 100000::bigint,
  'QA-005: the verified run earns its full rate though the outcome is Failed; closed runs earn nothing');
select is(pg_temp.payable(), 100000::bigint,
  'the settlement is payable: earnings less the deposit already paid (20 000 + 80 000)');
select lives_ok($$ select private.settle_closed_assignment(pg_temp.id('911.assignment')) $$, 'settling again ...');
select is(pg_temp.payable(), 100000::bigint, '... never pays twice');

select * from finish();
rollback;
