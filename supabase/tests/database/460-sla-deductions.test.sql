-- SLA breaches and suggested deductions (decision 0006 step 6c; Rod: all four breaches, a percentage
-- of the run's rate capped per run, set by Tenkara per agreement; the app suggests, an approver decides).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('real', '921', 'MFR-921');
update public.agreements
   set sla_production_days = 1, sla_late_production_pct = 2, sla_late_observation_pct = 5,
       sla_missed_observation_pct = 10, sla_correction_pct = 3, sla_invalid_pct = 50, sla_cap_pct = 20
 where id = pg_temp.id('921.agreement');
select pg_temp.act_as(pg_temp.id('921.owner'));
select pg_temp.accept(pg_temp.id('921.agreement'));
select public.commit_run(pg_temp.id('921.run'));
reset role;
-- Committed three days and an hour ago (fixture only), produced now: 2 days and 1 hour late.
set local session_replication_role = replica;
update public.runs set committed_at = now() - interval '3 days 1 hour' where id = pg_temp.id('921.run');
set local session_replication_role = origin;
select pg_temp.act_as(pg_temp.id('921.operator'));
select public.log_production(pg_temp.id('921.run'), gen_random_uuid(), now(),
  '{"temp": {"value": 25}, "thickness": {"value": 100}}');
reset role;
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select public.review_run(pg_temp.id('921.run'), (select revision from public.runs where id = pg_temp.id('921.run')),
  'needs_correction', null, 'Thickness photo missing');
reset role;

select plan(16);

-- ===================== Terms in the agreement =====================
select ok(private.sla_terms_text('{"production_days": "1", "late_production_pct": "2", "cap_pct": "20"}')
            like '%Production is due within 1 days%up to 2% of the run''s rate per day late%never exceed 20% of its rate%',
  'the SLA terms are written into the agreement text the manufacturer accepts');
select is(private.sla_terms_text('{}'), '', 'no terms, no paragraph');
select throws_like($$ insert into public.agreements (program_id, organization_id, version, currency, rate_per_run_minor,
                        payment_terms, sla_late_production_pct)
                      values (pg_temp.id('921.program'), pg_temp.id('921.org'), 9, 'USD', 1, 'at_completion', 2) $$,
  '%agreements_sla_late_production%', 'a late-production rate needs the days production is due in');

-- ===================== Breaches and the suggestion =====================
select results_eq($$ select breach, detail, amount_minor from public.sla_breaches(pg_temp.id('921.assignment')) order by breach $$,
  $$ values ('correction', 1, 3000::bigint), ('late_production', 3, 6000::bigint) $$,
  'breaches come from the records: 3 days late at 2 %, one correction at 3 %');
select is((select distinct run_suggested_minor from public.sla_breaches(pg_temp.id('921.assignment'))), 9000::bigint,
  'the suggestion adds them up for the run');
select pg_temp.act_as(pg_temp.id('921.owner'));
select is((select count(*)::int from public.sla_breaches(pg_temp.id('921.assignment'))), 2,
  'the company owner sees the breaches and the suggestion');
reset role;
select pg_temp.act_as(pg_temp.id('921.operator'));
select is((select count(*)::int from public.sla_breaches(pg_temp.id('921.assignment'))), 0,
  'QA-030: an operator does not see money');
reset role;

-- ===================== The approver decides =====================
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select throws_like($$ select public.record_deduction(pg_temp.id('921.run'), 1000, 'Late') $$,
  '%only payment approvers%', 'a reviewer can''t record a deduction');
reset role;
select pg_temp.act_as(pg_temp.id('df_approver'), 'aal1');
select throws_like($$ select public.record_deduction(pg_temp.id('921.run'), 1000, 'Late') $$,
  '%two-step sign-in%', 'an approver needs two-step sign-in');
reset role;
select pg_temp.act_as(pg_temp.id('df_approver'));
select throws_like($$ select public.record_deduction(pg_temp.id('921.run'), 1000, ' ') $$,
  '%reason%', 'a deduction needs a reason the manufacturer sees');
select throws_like($$ select public.record_deduction(pg_temp.id('921.run'), 100001, 'Late') $$,
  '%at most the run''s rate%', 'a deduction can''t exceed the run''s rate');
select lives_ok($$ select public.record_deduction(pg_temp.id('921.run'), 5000, 'Production 3 days late; we suggested 90.00 and settled on 50.00') $$,
  'the approver decides an amount below the suggestion, with a reason');
reset role;
select is((select amount_minor from public.ledger_entries where run_id = pg_temp.id('921.run') and idempotency_key like 'deduction:%'),
  -5000::bigint, 'the deduction reduces what is payable');
select results_eq($$ select distinct run_suggested_minor, run_deducted_minor from public.sla_breaches(pg_temp.id('921.assignment')) $$,
  $$ values (4000::bigint, 5000::bigint) $$, 'the suggestion now counts what was already deducted');
select pg_temp.act_as(pg_temp.id('921.owner'));
select is((select reason from public.payment_deductions), 'Production 3 days late; we suggested 90.00 and settled on 50.00',
  'the company owner sees the deduction with its reason');
reset role;
select throws_like($$ update public.payment_deductions set amount_minor = 1 $$, '%never changed%', 'deductions are never edited');

select * from finish();
rollback;
