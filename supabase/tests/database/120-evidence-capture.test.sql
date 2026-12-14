-- M7 Evidence capture (database).
-- QA-010 (the same or a near-identical photo on two runs is flagged), QA-012 (with the AI provider
-- down, evidence is kept and nothing waits on it), QA-044 (no one reads another company's
-- originals through the storage API), AI review records and their access rules.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '971', 'MFR-971');
select pg_temp.slice_fixture('synthetic', '972', 'MFR-972');

create function pg_temp.register(p_run uuid, p_sha text) returns uuid language sql as $$
  select evidence_id from public.register_evidence(gen_random_uuid(), p_run, null, null, 'photo', 'image/jpeg',
    2000000, p_sha, 2000, 1500, 'in_app',
    '{"brightness": 120, "dark_share": 0.01, "bright_share": 0.01, "long_edge": 2000}', null, now(),
    gen_random_uuid(), 'test');
$$;
grant execute on function pg_temp.register(uuid, text) to authenticated;

select plan(17);

-- ===================== QA-010: exact duplicates =====================
select pg_temp.act_as(pg_temp.id('971.operator'));
insert into t select 'a1', pg_temp.register(pg_temp.id('971.run'), repeat('c', 64));
insert into t select 'a2', pg_temp.register(pg_temp.id('971.run'), repeat('d', 64));
reset role;
select pg_temp.act_as(pg_temp.id('972.operator'));
insert into t select 'b1', pg_temp.register(pg_temp.id('972.run'), repeat('c', 64));
reset role;
select is((select count(*)::int from public.flags where run_id = pg_temp.id('972.run') and kind = 'duplicate_evidence'), 1,
  'QA-010: the same file on another company''s run is flagged as a duplicate');
select is((select count(*)::int from public.flags where run_id = pg_temp.id('971.run') and kind = 'duplicate_evidence'), 0,
  'the first upload carries no duplicate flag');

-- ===================== QA-010: near duplicates (perceptual hash) =====================
select pg_temp.act_as(pg_temp.id('971.operator'));
select throws_like($$ select public.record_evidence_phash(pg_temp.id('a1'), 'ffffffffffffffff') $$,
  '%permission denied%', 'recording a perceptual hash is for the worker only');
reset role;
set local role service_role;
select is(public.record_evidence_phash(pg_temp.id('a2'), 'f0f0f0f0f0f0f0f0'), 0, 'the first photo has nothing to match');
reset role;
-- Run 972's photo differs in 3 of 64 bits: the same scene, re-photographed or re-saved.
select pg_temp.act_as(pg_temp.id('972.operator'));
insert into t select 'b2', pg_temp.register(pg_temp.id('972.run'), repeat('e', 64));
insert into t select 'b3', pg_temp.register(pg_temp.id('972.run'), repeat('f', 64));
reset role;
set local role service_role;
select is(public.record_evidence_phash(pg_temp.id('b2'), 'f0f0f0f0f0f0f0f7'), 1,
  'QA-010: a near-identical photo on another run is matched');
select is(public.record_evidence_phash(pg_temp.id('b3'), '0f0f0f0f0f0f0f0f'), 0, 'a different photo is not');
reset role;
select ok((select detail like 'Photo looks almost identical to one on run R001%' from public.flags
            where run_id = pg_temp.id('972.run') and kind = 'near_duplicate_evidence'),
  'QA-010: the near duplicate is flagged for review, naming the other run');
select is((select count(*)::int from public.jobs where type = 'evidence.ai_review'), 3,
  'a Claude review is queued for each processed photo');

-- ===================== QA-012: AI provider down =====================
set local role service_role;
select isnt(public.record_ai_review(pg_temp.id('a2'), 'unavailable', 'claude-opus-5-5', '', 'evidence-review/v1', '{}',
              'provider error 529'), null, 'when Claude is unavailable, the worker records that no review ran');
reset role;
select results_eq($$ select status::text from public.evidence where id = pg_temp.id('a2') $$,
  $$ values ('pending_upload') $$, 'QA-012: the evidence itself is untouched');
select is((select count(*)::int from public.flags where run_id = pg_temp.id('971.run') and kind like 'ai_%'), 0,
  'QA-012: an unavailable review raises no flag; people review as usual');

-- ===================== Completed reviews =====================
set local role service_role;
select isnt(public.record_ai_review(pg_temp.id('b2'), 'completed', 'claude-opus-5-5', 'claude-opus-5-5', 'evidence-review/v1',
              '{"label_visible": false, "label_matches": null, "reference_card_present": true, "visible_changes": ["blistering"], "image_problems": ["glare"]}',
              ''), null, 'a completed review is stored with its model and prompt version');
select is(public.record_ai_review(pg_temp.id('b2'), 'completed', 'claude-opus-5-5', 'claude-opus-5-5', 'evidence-review/v1', '{}', ''),
          (select id from public.ai_reviews where evidence_id = pg_temp.id('b2')),
  'a repeated job stores nothing new');
reset role;
select results_eq($$ select kind from public.flags where run_id = pg_temp.id('972.run') and kind like 'ai_%' order by kind $$,
  $$ values ('ai_image_problem'), ('ai_label_not_visible') $$,
  'a hidden label and an image problem become low-weight review flags');

-- ===================== Access =====================
select pg_temp.act_as(pg_temp.id('972.owner'));
select is_empty($$ select id from public.ai_reviews $$, 'manufacturers don''t see AI reviews');
select is_empty($$ select name from storage.objects where bucket_id = 'evidence-originals' $$,
  'QA-044: originals can''t be listed or read through the storage API');
reset role;
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select is((select count(*)::int from public.ai_reviews), 2, 'Datafield reviewers see the AI reviews');
reset role;

select * from finish();
rollback;
