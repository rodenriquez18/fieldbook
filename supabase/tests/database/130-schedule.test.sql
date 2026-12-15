-- M8 Observations and scheduling (database).
-- QA-013 (a window that crosses a daylight-saving change or a time zone is correct), QA-014 (a
-- missed observation is recorded as Missed and later ones stay valid), QA-034 (a check after the
-- late limit is kept as unscheduled and the missed one is unchanged), reminders.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '981', 'MFR-981');
select pg_temp.slice_fixture('synthetic', '982', 'MFR-982');
select pg_temp.slice_fixture('synthetic', '983', 'MFR-983');
update public.organizations set time_zone = 'America/New_York' where id = pg_temp.id('982.org');

-- Accept, commit and produce: 981 eight days ago (Manila), 982 just before the US daylight-saving
-- change (New York, Mar 8 2026), 983 at 00:30 Manila time (still the previous day in UTC).
-- These fixtures log production weeks back and on fixed dates to test windows across daylight
-- saving time and missed check-ins. Real logs may be at most 3 days back (EC-07, tested in
-- 230-review-flags), so that check is switched off for this transaction only.
alter table public.runs disable trigger runs_check_production_time;
do $$
declare p text;
begin
  foreach p in array array['981', '982', '983'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p || '.owner'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
    perform pg_temp.accept(pg_temp.id(p || '.agreement'));
    perform public.commit_run(pg_temp.id(p || '.run'));
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p || '.operator'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
    perform public.acknowledge_guidelines(pg_temp.id(p || '.protocol'));
    perform public.log_production(pg_temp.id(p || '.run'), gen_random_uuid(),
      case p when '981' then now() - interval '8 days'
             when '982' then timestamptz '2026-03-05 15:00 America/New_York'
             else timestamptz '2026-06-02 00:30 Asia/Manila' end,
      '{"temp": {"value": 25}, "thickness": {"value": 100}}');
  end loop;
end $$;
reset role;
alter table public.runs enable trigger runs_check_production_time;

create function pg_temp.obs(p text, d integer) returns uuid language sql stable as $$
  select o.id from public.observations o where o.run_id = pg_temp.id(p || '.run') and o.day_offset = d and o.kind = 'scheduled';
$$;
create function pg_temp.code(p text) returns text language sql stable as $$
  select code from public.samples where run_id = pg_temp.id(p || '.run') limit 1;
$$;
grant execute on function pg_temp.obs(text, integer), pg_temp.code(text) to authenticated, service_role;

select plan(17);

-- ===================== QA-013: daylight saving and time zones =====================
select results_eq($$ select (window_start at time zone 'America/New_York')::text, (window_end at time zone 'America/New_York')::text
                      from public.observations where id = pg_temp.obs('982', 0) $$,
  $$ values ('2026-03-04 00:00:00', '2026-03-07 00:00:00') $$,
  'day 0 window opens and closes at local midnight before the change (EST)');
select results_eq($$ select (window_start at time zone 'America/New_York')::text, (window_end at time zone 'America/New_York')::text,
                            (late_until at time zone 'America/New_York')::text
                      from public.observations where id = pg_temp.obs('982', 7) $$,
  $$ values ('2026-03-11 00:00:00', '2026-03-14 00:00:00', '2026-03-16 00:00:00') $$,
  'QA-013: the day 7 window, after the clocks change, still opens and closes at local midnight (EDT)');
select results_eq($$ select (window_start at time zone 'UTC')::text from public.observations
                      where id in (pg_temp.obs('982', 0), pg_temp.obs('982', 7)) order by day_offset $$,
  $$ values ('2026-03-04 05:00:00'), ('2026-03-11 04:00:00') $$,
  'QA-013: in UTC the two windows open an hour apart in clock terms, as the local offset changed');
select results_eq($$ select (window_start at time zone 'Asia/Manila')::text from public.observations
                      where id = pg_temp.obs('983', 0) $$,
  $$ values ('2026-06-01 00:00:00') $$,
  'QA-013: production at 00:30 Manila counts as Manila''s June 2 (day 0 window from June 1), not UTC''s June 1');

-- ===================== QA-014: missed, later ones valid =====================
select pg_temp.act_as(pg_temp.id('981.operator'));
select throws_like($$ select public.sweep_observation_schedule() $$, '%permission denied%', 'only the worker sweeps the schedule');
reset role;
set local role service_role;
select ok(public.sweep_observation_schedule() >= 1, 'the worker sweeps the schedule');
select is(public.sweep_observation_schedule(), 0, 'a second sweep changes nothing');
reset role;
select results_eq($$ select status::text, status_reason from public.observations where id = pg_temp.obs('981', 0) $$,
  $$ values ('missed', 'Not recorded before the late limit') $$, 'QA-014: day 0, past its late limit, is Missed');
select is((select status::text from public.observations where id = pg_temp.obs('981', 7)), 'scheduled',
  'QA-014: day 7 stays valid');
select ok((select detail = 'Day 0 observation missed' from public.flags where run_id = pg_temp.id('981.run') and kind = 'observation_missed'),
  'QA-014: the miss is flagged for review');
select pg_temp.act_as(pg_temp.id('981.operator'));
select is((select open_observation_id from public.scan_sample(pg_temp.code('981'), 'camera')), pg_temp.obs('981', 7),
  'QA-014: scanning the sample opens day 7, the next valid observation');

-- ===================== QA-034: after the late limit =====================
select throws_like($$ select public.submit_observation(pg_temp.obs('981', 0), gen_random_uuid(), 'camera', '{"rating": {"value": 3}}') $$,
  '%already submitted%', 'QA-034: the missed observation can''t be submitted');
select isnt(public.record_unscheduled_observation((select id from public.samples where run_id = pg_temp.id('981.run')),
              gen_random_uuid(), 'camera', '{"rating": {"value": 3}}', 'checked late'), null,
  'QA-034: the check is recorded as an unscheduled observation');
reset role;
select is((select status::text from public.observations where id = pg_temp.obs('981', 0)), 'missed',
  'QA-034: the missed observation is unchanged');

-- ===================== Reminders =====================
set local role service_role;
select results_eq($$ select due_count, overdue_count from public.due_reminders(0) where user_id = pg_temp.id('981.operator') $$,
  $$ values (1, 0) $$, 'the operator is due a reminder for day 7');
select public.record_reminder(pg_temp.id('981.operator'), (now() at time zone 'Asia/Manila')::date, 1, 0, 'not_sent', 'email not configured');
select is_empty($$ select user_id from public.due_reminders(0) where user_id = pg_temp.id('981.operator') $$,
  'at most one reminder per person per local day');
reset role;
select pg_temp.act_as(pg_temp.id('982.operator'));
select is_empty($$ select id from public.reminder_deliveries $$, 'people see only their own reminders');
reset role;

select * from finish();
rollback;
