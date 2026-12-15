-- Guideline files (spec "Guidelines and progress checklist"): PDF attachments and good / bad
-- example photos belong to a draft protocol version, lock when it is published (QA-004), are
-- readable by whoever may read the version's guidelines, and carry over to the next version.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '901', 'MFR-901');
select pg_temp.slice_fixture('synthetic', '902', 'MFR-902');

create function pg_temp.arrive(p_file uuid) returns void
language sql as $$
  insert into storage.objects (bucket_id, name, metadata)
  select 'guideline-files', f.storage_path, jsonb_build_object('size', f.byte_size)
    from public.guideline_files f where f.id = p_file;
$$;

select plan(16);

-- ===================== Registering =====================
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ select public.register_guideline_file(pg_temp.id('901.protocol'), 'attachment', '', 'sop.pdf',
                        'application/pdf', 1000, repeat('a', 64)) $$,
  '%only a draft version%', 'QA-004: a published version gets no new files');
select lives_ok($$ insert into t values ('v2', public.create_protocol_version(pg_temp.id('901.program'))) $$,
  'the designer starts version 2');
select throws_like($$ select public.register_guideline_file(pg_temp.id('v2'), 'attachment', '', 'sop.png',
                        'image/png', 1000, repeat('a', 64)) $$,
  '%guideline_files_check%', 'an attachment is a PDF');
select throws_like($$ select public.register_guideline_file(pg_temp.id('v2'), 'good_example', '', 'good.pdf',
                        'application/pdf', 1000, repeat('a', 64)) $$,
  '%guideline_files_check%', 'an example is a photo');
select lives_ok($$ insert into t values ('pdf', (public.register_guideline_file(pg_temp.id('v2'), 'attachment', 'Full SOP',
                     'sop.pdf', 'application/pdf', 1000, repeat('a', 64)) ->> 'id')::uuid) $$,
  'the designer registers a PDF attachment');
select lives_ok($$ insert into t values ('good', (public.register_guideline_file(pg_temp.id('v2'), 'good_example', 'Sharp, label visible',
                     'good.jpg', 'image/jpeg', 2000, repeat('b', 64)) ->> 'id')::uuid) $$,
  'and a good example photo');
select throws_like($$ select public.confirm_guideline_file(pg_temp.id('pdf')) $$, '%not arrived%',
  'a file is confirmed only once it has arrived');
reset role;
select pg_temp.arrive(pg_temp.id('pdf'));
select pg_temp.act_as(pg_temp.id('df_designer'));
select isnt(public.confirm_guideline_file(pg_temp.id('pdf')), null, 'the PDF is confirmed');
reset role;

-- ===================== Who may add and read =====================
select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.register_guideline_file(pg_temp.id('v2'), 'attachment', '', 'x.pdf',
                        'application/pdf', 1000, repeat('a', 64)) $$,
  '%only Datafield designers%', 'an operator can''t add guideline files');
select is((select count(*)::int from public.guideline_files), 0, 'an operator doesn''t see files of a draft version');
reset role;

-- Publish version 2 (the publish rules are tested in 090; here only the lock matters).
update public.protocol_versions set status = 'published', published_at = now() where id = pg_temp.id('v2');

select pg_temp.act_as(pg_temp.id('901.operator'));
select is((select count(*)::int from public.guideline_files), 1,
  'the assigned operator sees the received file of the published version, not the unconfirmed one');
reset role;
select pg_temp.act_as(pg_temp.id('902.operator'));
select is((select count(*)::int from public.guideline_files), 0, 'another program''s operator sees nothing');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ select public.remove_guideline_file(pg_temp.id('pdf')) $$, '%published and locked%',
  'QA-004: a published version''s files can''t be removed');

-- ===================== Carried to the next version =====================
select lives_ok($$ insert into t values ('v3', public.create_protocol_version(pg_temp.id('901.program'))) $$,
  'the designer starts version 3');
select results_eq($$ select kind::text, caption, storage_path from public.guideline_files
                     where protocol_version_id = pg_temp.id('v3') $$,
  $$ select kind::text, caption, storage_path from public.guideline_files where id = pg_temp.id('pdf') $$,
  'the received PDF carries over, pointing at the same stored file; the unconfirmed photo doesn''t');
select lives_ok($$ select public.remove_guideline_file((select id from public.guideline_files
                                                          where protocol_version_id = pg_temp.id('v3'))) $$,
  'a draft version''s file can be removed');
reset role;

select * from finish();
rollback;
