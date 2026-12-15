-- M13 Storage and retention (database).
-- QA-021 (a failed Drive copy leaves the original untouched and blocks archiving), QA-022 (a failed
-- restore test prevents deletion, which is logged and reported), the five archive checks, the
-- retention policy (default never), program closing, and access.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('real', '971', 'MFR-971');
insert into t values ('df_admin', pg_temp.create_user('df-admin-971@datafield.example.test'));
select pg_temp.add_member(pg_temp.id('df_admin'), pg_temp.id('df'), '{admin}');

select plan(43);

-- An original being uploaded is not tracked yet; once received it is queued for a Drive copy.
insert into public.evidence (run_id, kind, storage_path, mime_type, byte_size, sha256, capture_method, request_id,
  uploaded_by, status)
values (pg_temp.id('971.run'), 'photo', pg_temp.id('971.run') || '/orig.jpg', 'image/jpeg', 1000, repeat('a', 64),
  'in_app', gen_random_uuid(), pg_temp.id('971.operator'), 'pending_upload');
insert into t select 'ev', id from public.evidence where storage_path like '%/orig.jpg';
select is((select count(*)::int from public.file_copies), 0, 'an original still uploading is not tracked');
update public.evidence set status = 'received', received_at = now() where id = pg_temp.id('ev');
insert into t select 'fc', id from public.file_copies where file_id = pg_temp.id('ev');
select is((select drive_status::text from public.file_copies where id = pg_temp.id('fc')), 'pending',
  'a received original gets a Drive copy record');
select is((select count(*)::int from public.jobs where type = 'drive.copy' and payload ->> 'file_copy_id' = pg_temp.id('fc')::text),
  1, 'and a drive.copy job');
select is((select bucket || '|' || byte_size || '|' || sha256 from public.file_copies where id = pg_temp.id('fc')),
  'evidence-originals|1000|' || repeat('a', 64), 'the record pins the original''s bucket, size and checksum');
select is((select jsonb_agg(f ->> 'scope') from jsonb_array_elements(public.drive_copy_context(pg_temp.id('fc')) -> 'folders') f),
  '["company", "program", "run"]'::jsonb, 'the Drive folders are company, program, run (and sample when there is one)');
select is(public.drive_copy_context(pg_temp.id('fc')) ->> 'file_name', 'FB-971-R001-' || left(pg_temp.id('ev')::text, 8) || '.jpg',
  'a run-level photo (no sample) is named after the run');
select is(public.record_drive_folder('program', pg_temp.id('971.program'), 'folderA'), 'folderA', 'a Drive folder is tracked by ID');
select is(public.record_drive_folder('program', pg_temp.id('971.program'), 'folderB'), 'folderA',
  'and recording it twice keeps the first ID');

-- The original as stored (the worker deletes it only after an approved archive decision).
insert into storage.objects (bucket_id, name) values ('evidence-originals', pg_temp.id('971.run') || '/orig.jpg');

-- QA-021: the Drive copy fails.
select is(public.record_drive_copy(pg_temp.id('fc'), 'failed', null, null, null, 'Drive returned 500')::text, 'failed',
  'QA-021: a failed copy is recorded as failed');
select is((select drive_error from public.file_copies where id = pg_temp.id('fc')), 'Drive returned 500', 'with the error');
select is((select status::text || '|' || storage_path || '|' || sha256 from public.evidence where id = pg_temp.id('ev')),
  'received|' || pg_temp.id('971.run') || '/orig.jpg|' || repeat('a', 64), 'QA-021: the evidence record is untouched');
select is((select count(*)::int from storage.objects where bucket_id = 'evidence-originals' and name = pg_temp.id('971.run') || '/orig.jpg'),
  1, 'QA-021: the original is preserved in storage');
select is(public.record_drive_copy(pg_temp.id('fc'), 'copied', 'drv1', 1000, repeat('b', 64), null)::text, 'failed',
  'a copy whose checksum does not match the original never counts as copied');
update public.jobs set status = 'succeeded' where type = 'drive.copy';
select is(public.requeue_drive_copies(), 1, 'an unproven copy is queued again');
select is(public.requeue_drive_copies(), 0, 'but not twice while a job is waiting');

-- Archiving is refused for every unmet check, and nothing is deleted.
select ok(not public.begin_archive(pg_temp.id('fc')), 'QA-021: archiving is refused while the Drive copy is missing');
select is((select reasons from public.archive_events where file_copy_id = pg_temp.id('fc') order by created_at desc limit 1),
  array['program_not_closed', 'retention_never', 'drive_copy_missing', 'restore_test_missing'],
  'the refusal names every failed check');
select is((select archived_at from public.file_copies where id = pg_temp.id('fc')), null, 'nothing is archived');
select is((select count(*)::int from public.notifications where event = 'archive_refused'), 1, 'the refusal is reported');
select is((select payload from public.notifications where event = 'archive_refused'),
  '{"program": "971", "flags": 1}'::jsonb, 'with codes only');
select throws_ok($$select public.record_archive(pg_temp.id('fc'), true, 'deleted')$$, '55000',
  'no approved archive decision for this file', 'a deletion cannot be recorded without an approved decision');

-- The copy succeeds.
select is(public.record_drive_copy(pg_temp.id('fc'), 'copied', 'drv1', 1000, repeat('a', 64), null)::text, 'copied',
  'a copy with matching size and checksum is proven');

-- Only an admin closes the program and sets the retention policy (default never).
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_ok($$select public.close_program(pg_temp.id('971.program'))$$, '42501',
  'only a Datafield admin can close a program', 'a designer cannot close a program');
select throws_ok($$select public.set_retention_policy(pg_temp.id('971.program'), 30)$$, '42501',
  'only a Datafield admin can set the retention policy', 'a designer cannot set the retention policy');
select pg_temp.act_as(pg_temp.id('df_admin'), 'aal1');
select throws_ok($$select public.close_program(pg_temp.id('971.program'))$$, '42501',
  'only a Datafield admin can close a program', 'an admin without two-step sign-in cannot either');
select pg_temp.act_as(pg_temp.id('df_admin'));
select lives_ok($$select public.close_program(pg_temp.id('971.program'))$$, 'an admin closes the program');
select lives_ok($$select public.set_retention_policy(pg_temp.id('971.program'), 30)$$, 'and sets a 30-day policy');
reset role;
select ok(not public.begin_archive(pg_temp.id('fc')), 'the retention period has not passed yet');
select is((select reasons from public.archive_events where file_copy_id = pg_temp.id('fc') order by created_at desc limit 1),
  array['retention_not_passed', 'restore_test_missing'], 'retention and the restore test still block');
update public.programs set closed_at = now() - interval '31 days' where id = pg_temp.id('971.program');

-- A release that is not delivered blocks archiving.
insert into public.dataset_releases (program_id, version, release_kind, status, generator_version, rules_version,
  manifest, manifest_sha256, released_at)
values (pg_temp.id('971.program'), '1.0', 'commercial', 'released', 'fieldbook-release/2', 'r1', '{}', repeat('d', 64), now());
select ok('releases_not_delivered' = any(private.archive_blockers(pg_temp.id('fc'))), 'an undelivered release blocks archiving');
insert into public.release_deliveries (release_id, buyer, license, recorded_by)
select id, 'Buyer A', 'Licence A', pg_temp.id('df_admin') from public.dataset_releases where program_id = pg_temp.id('971.program');
select ok(not ('releases_not_delivered' = any(private.archive_blockers(pg_temp.id('fc')))), 'once delivered it no longer blocks');

-- QA-022: the restore test fails.
select is(public.record_restore_test(pg_temp.id('fc'), repeat('c', 64), null)::text, 'failed',
  'QA-022: a restored file with the wrong checksum fails the test');
select ok(not public.begin_archive(pg_temp.id('fc')), 'QA-022: deletion is prevented');
select is((select outcome || ':' || array_to_string(reasons, ',') from public.archive_events
            where file_copy_id = pg_temp.id('fc') order by created_at desc limit 1),
  'refused:restore_test_failed', 'QA-022: the refusal is logged with the reason');
select is((select count(*)::int from storage.objects where bucket_id = 'evidence-originals' and name = pg_temp.id('971.run') || '/orig.jpg'),
  1, 'QA-022: the original is still in storage');
select is(public.enqueue_archive_jobs(), 1, 'eligible originals are queued for an archive attempt');

-- All five checks pass: the decision is logged before the deletion.
select is(public.record_restore_test(pg_temp.id('fc'), repeat('a', 64), null)::text, 'passed', 'a matching restore passes');
select ok(public.begin_archive(pg_temp.id('fc')), 'all five checks pass: archiving is approved');
select lives_ok($$select public.record_archive(pg_temp.id('fc'), true, 'deleted from evidence-originals')$$, 'the deletion is recorded');
select is((select array_agg(outcome order by created_at, id) from public.archive_events where file_copy_id = pg_temp.id('fc')),
  array['refused', 'refused', 'refused', 'approved', 'deleted'], 'the full history is in the log');
select throws_ok($$update public.archive_events set detail = 'x'$$, 'P0001', 'archive_events is append-only', 'the archive log is append-only');

-- Access.
select pg_temp.act_as(pg_temp.id('971.owner'));
select is((select count(*)::int from public.file_copies) + (select count(*)::int from public.archive_events), 0,
  'a manufacturer sees no storage records');
select throws_ok($$select public.begin_archive(pg_temp.id('fc'))$$, '42501', null, 'only the worker can ask to archive');
reset role;

select * from finish();
rollback;
