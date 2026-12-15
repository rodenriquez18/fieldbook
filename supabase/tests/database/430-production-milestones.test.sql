-- Production review and payment milestones (decision 0006, step 6; Rod: A, two fixed points).
-- A data reviewer verifies production before the observations finish; on milestone terms the
-- agreed percentage of the run's rate is earned then, the rest at final verification. A run found
-- invalid voids what it earned; an incomplete run earning less than its production milestone has
-- the difference voided. Terms lock at commitment. Pay never depends on the outcome (QA-005).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
insert into public.expert_profiles (user_id, qualifications, synthetic)
  values (pg_temp.id('df_expert'), 'Synthetic test expert', true);
select pg_temp.slice_fixture('real', '904', 'MFR-904', 'milestones', 30);
select pg_temp.slice_fixture('real', '905', 'MFR-905', 'milestones', 40);
select pg_temp.slice_fixture('real', '906', 'MFR-906', 'milestones', 60);
select pg_temp.slice_fixture('synthetic', '907', 'MFR-907');

create function pg_temp.produce(p text) returns void
language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.id(p || '.owner'));
  perform pg_temp.accept(pg_temp.id(p || '.agreement'));
  perform public.commit_run(pg_temp.id(p || '.run'));
  reset role;
  perform pg_temp.act_as(pg_temp.id(p || '.operator'));
  perform public.log_production(pg_temp.id(p || '.run'), gen_random_uuid(), now(),
    '{"temp": {"value": 25}, "thickness": {"value": 100}}');
  reset role;
end $$;
create function pg_temp.rev(p text) returns integer
language sql as $$ select revision from public.runs where id = pg_temp.id(p || '.run') $$;
create function pg_temp.earned(p text) returns bigint
language sql as $$
  select coalesce(sum(amount_minor), 0)::bigint from public.ledger_entries
   where run_id = pg_temp.id(p || '.run') and (kind = 'earned' or (kind = 'void' and idempotency_key like 'void:earned:%'))
$$;
create function pg_temp.payable(p text) returns bigint
language sql as $$
  select coalesce(sum(amount_minor), 0)::bigint from public.ledger_entries
   where run_id = pg_temp.id(p || '.run') and (kind = 'payable' or (kind = 'void' and idempotency_key like 'void:payable:%'))
$$;
select pg_temp.produce('904');
select pg_temp.produce('905');
select pg_temp.produce('906');
select pg_temp.produce('907');

select plan(22);

-- ===================== Terms =====================
select throws_like($$ insert into public.agreements (program_id, organization_id, version, currency, rate_per_run_minor, payment_terms)
                      values (pg_temp.id('904.program'), pg_temp.id('904.org'), 9, 'USD', 1, 'milestones') $$,
  '%agreements_milestone_pct%', 'milestone terms need the production percentage');
select throws_like($$ insert into public.agreements (program_id, organization_id, version, currency, rate_per_run_minor, payment_terms,
                        production_milestone_pct)
                      values (pg_temp.id('904.program'), pg_temp.id('904.org'), 9, 'USD', 1, 'at_completion', 30) $$,
  '%agreements_milestone_pct%', 'other terms take no production percentage');
select is((select production_milestone_pct from public.runs where id = pg_temp.id('904.run')), 30::numeric,
  'the percentage is locked onto the run when it is committed');
select throws_like($$ update public.runs set production_milestone_pct = 50 where id = pg_temp.id('904.run') $$,
  '%locked terms%', 'QA-054: a committed run''s milestone percentage can''t change');

-- ===================== Production review =====================
select pg_temp.act_as(pg_temp.id('904.operator'));
select throws_like($$ select public.review_production(pg_temp.id('904.run'), pg_temp.rev('904')) $$,
  '%only data reviewers%', 'a manufacturer can''t review its own production');
reset role;
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select throws_like($$ select public.review_production(pg_temp.id('904.run'), pg_temp.rev('904') - 1) $$,
  '%record changed%', 'QA-015: a production review on an out-of-date revision is refused');
select lives_ok($$ select public.review_production(pg_temp.id('904.run'), pg_temp.rev('904'), 'Values and batch sheet match') $$,
  'the data reviewer verifies production while observations continue');
select throws_like($$ select public.review_production(pg_temp.id('904.run'), pg_temp.rev('904')) $$,
  '%already verified%', 'production is verified once');
reset role;
select results_eq($$ select stage::text, decision::text, outcome::text from public.reviews where run_id = pg_temp.id('904.run') $$,
  $$ values ('production', 'verified', null::text) $$, 'the production review records no outcome');
select results_eq($$ select quality_status::text, production_verified_at is not null from public.runs where id = pg_temp.id('904.run') $$,
  $$ values ('pending_review', true) $$, 'the run stays pending its final review');
select is(pg_temp.earned('904'), 30000::bigint, 'the production milestone earns 30 % of the rate');
select pg_temp.act_as(pg_temp.id('904.operator'));
select ok((select production_verified_at is not null from public.runs where id = pg_temp.id('904.run')),
  'the manufacturer sees that production is verified');
select throws_like($$ select production_milestone_pct from public.runs where id = pg_temp.id('904.run') $$,
  '%permission denied%', 'QA-030: the percentage is not readable column by column');
reset role;
select is(pg_temp.payable('904'), 30000::bigint, 'and it is payable at once');

-- ===================== Final verification =====================
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select public.review_run(pg_temp.id('904.run'), pg_temp.rev('904'), 'verified', 'failed', '');
reset role;
select pg_temp.act_as(pg_temp.id('df_expert'));
select public.expert_verify_run(pg_temp.id('904.run'), pg_temp.rev('904'), 'verified', 'failed');
reset role;
select is(pg_temp.earned('904'), 100000::bigint, 'QA-005: final verification earns the rest, though the outcome is Failed');
select is(pg_temp.payable('904'), 100000::bigint, 'the rest is payable at once');
select lives_ok($$ select private.record_milestone(pg_temp.id('904.run'), 'final') $$, 'recording again ...');
select is(pg_temp.earned('904'), 100000::bigint, '... never earns twice');

-- ===================== Invalid voids the production milestone =====================
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select public.review_production(pg_temp.id('905.run'), pg_temp.rev('905'));
select public.review_run(pg_temp.id('905.run'), pg_temp.rev('905'), 'invalid', null, 'Wrong substrate used');
reset role;
select results_eq($$ select pg_temp.earned('905'), pg_temp.payable('905') $$, $$ values (0::bigint, 0::bigint) $$,
  'a run found invalid voids the production milestone it earned');

-- ===================== Incomplete below the milestone =====================
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select public.review_production(pg_temp.id('906.run'), pg_temp.rev('906'));
reset role;
-- One of the two scheduled observations verified, the other missed: pro rata 50 % < milestone 60 %.
update public.observations set status = 'verified', submitted_at = now() where run_id = pg_temp.id('906.run') and day_offset = 0;
update public.observations set status = 'missed' where run_id = pg_temp.id('906.run') and day_offset = 7;
update public.runs set quality_status = 'incomplete' where id = pg_temp.id('906.run');
select private.record_earning(pg_temp.id('906.run'));
select results_eq($$ select pg_temp.earned('906'), pg_temp.payable('906') $$, $$ values (50000::bigint, 50000::bigint) $$,
  'an incomplete run earns its pro-rata amount in total; the excess milestone is voided');

-- ===================== Other terms =====================
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select lives_ok($$ select public.review_production(pg_temp.id('907.run'), pg_temp.rev('907')) $$,
  'production can be reviewed on any terms');
reset role;
select is((select count(*)::int from public.simulation_ledger_entries where run_id = pg_temp.id('907.run')), 0,
  'but only milestone terms earn at production');

select * from finish();
rollback;
