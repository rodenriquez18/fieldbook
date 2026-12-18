-- The phone's clock gap on photos, check-ins and the production log (ADR 0009): the gap between the
-- device's clock (sent in the x-device-now header) and the server's is kept once, when the record
-- is received, and never changed. No header, or a header that is not a time, keeps no gap.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '905', 'MFR-905');

create function pg_temp.device_at(p_seconds int) returns void language sql as $$
  select set_config('request.headers',
    json_build_object('x-device-now', to_char((now() + make_interval(secs => p_seconds)) at time zone 'utc',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))::text, true);
$$;
grant execute on function pg_temp.device_at(int) to authenticated;

select pg_temp.act_as(pg_temp.id('905.owner'));
select pg_temp.accept(pg_temp.id('905.agreement'));
select public.commit_run(pg_temp.id('905.run'));
reset role;

select plan(11);

-- The production log, sent from a phone 90 s fast.
select pg_temp.act_as(pg_temp.id('905.operator'));
select public.acknowledge_guidelines(pg_temp.id('905.protocol'));
select pg_temp.device_at(90);
select public.log_production(pg_temp.id('905.run'), gen_random_uuid(), now(),
  '{"temp": {"value": 25}, "thickness": {"value": 100}}');
reset role;
select is((select production_device_offset_ms from public.runs where id = pg_temp.id('905.run')), 90000,
  'the production log keeps the phone''s clock gap (90 s fast)');
insert into t select '905.sample', id from public.samples where run_id = pg_temp.id('905.run');

-- A photo from a phone 4 minutes slow; one sent without the header keeps no gap.
select pg_temp.act_as(pg_temp.id('905.operator'));
select * from public.scan_sample('FB-905-R001-S01', 'camera');
select pg_temp.device_at(-240);
insert into t select 'slow', evidence_id from public.register_evidence(gen_random_uuid(), pg_temp.id('905.run'),
  pg_temp.id('905.sample'), null, 'photo', 'image/jpeg', 2000000, repeat('c', 64), 2000, 1500, 'in_app',
  '{"brightness": 120, "dark_share": 0.01, "bright_share": 0.01, "long_edge": 2000}', null, now(), gen_random_uuid(), 'test');
select set_config('request.headers', '{}', true);
insert into t select 'none', evidence_id from public.register_evidence(gen_random_uuid(), pg_temp.id('905.run'),
  pg_temp.id('905.sample'), null, 'photo', 'image/jpeg', 2000000, repeat('d', 64), 2000, 1500, 'in_app',
  '{"brightness": 120, "dark_share": 0.01, "bright_share": 0.01, "long_edge": 2000}', null, now(), gen_random_uuid(), 'test');
select set_config('request.headers', '{"x-device-now": "yesterday-ish"}', true);
insert into t select 'junk', evidence_id from public.register_evidence(gen_random_uuid(), pg_temp.id('905.run'),
  pg_temp.id('905.sample'), null, 'photo', 'image/jpeg', 2000000, repeat('e', 64), 2000, 1500, 'in_app',
  '{"brightness": 120, "dark_share": 0.01, "bright_share": 0.01, "long_edge": 2000}', null, now(), gen_random_uuid(), 'test');
reset role;
select is((select device_offset_ms from public.evidence where id = pg_temp.id('slow')), -240000,
  'a photo keeps the phone''s clock gap (4 min slow)');
select is((select device_offset_ms from public.evidence where id = pg_temp.id('none')), null,
  'a photo sent without the device time keeps no gap');
select is((select device_offset_ms from public.evidence where id = pg_temp.id('junk')), null,
  'a device time that is not a time keeps no gap');

-- An unscheduled check-in from a phone 2 s fast.
select pg_temp.act_as(pg_temp.id('905.operator'));
select pg_temp.device_at(2);
insert into t select 'check', public.record_unscheduled_observation(pg_temp.id('905.sample'), gen_random_uuid(),
  'camera', '{"blistering": {"value": false}, "rating": {"value": 4}}', 'noticed a change');
reset role;
select is((select device_offset_ms from public.observations where id = pg_temp.id('check')), 2000,
  'a check-in keeps the phone''s clock gap');
select is((select device_offset_ms from public.observations
            where sample_id = pg_temp.id('905.sample') and kind = 'scheduled' and submitted_at is null limit 1), null,
  'a check-in not yet done has no gap');

-- Kept once: later changes to the record never rewrite it.
select set_config('request.headers', '{}', true);
update public.evidence set device_offset_ms = 0, phash = phash where id = pg_temp.id('slow');
select is((select device_offset_ms from public.evidence where id = pg_temp.id('slow')), -240000,
  'a later update keeps the photo''s gap');
update public.observations set device_offset_ms = 0 where id = pg_temp.id('check');
select is((select device_offset_ms from public.observations where id = pg_temp.id('check')), 2000,
  'the check-in''s gap can''t be rewritten');
update public.runs set production_device_offset_ms = 0 where id = pg_temp.id('905.run');
select is((select production_device_offset_ms from public.runs where id = pg_temp.id('905.run')), 90000,
  'the production log''s gap can''t be rewritten');

-- Regression: runs is read column by column; the company and the reviewer can read the gap.
select pg_temp.act_as(pg_temp.id('905.owner'));
select is((select production_device_offset_ms from public.runs where id = pg_temp.id('905.run')), 90000,
  'the company reads the production log''s gap (column grant)');
reset role;

-- Regression: the worker (service role) still writes these tables; with no header, nothing changes.
set local role service_role;
select lives_ok($$ update public.runs set revision = revision where id = pg_temp.id('905.run') $$,
  'the service role still updates a run (the trigger runs as its owner)');
reset role;

select * from finish();
rollback;
