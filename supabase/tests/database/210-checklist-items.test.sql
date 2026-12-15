-- M15: manual checklist tasks with proof upload, and retained-sample selection (spec: Instructions
-- and checklist; Detection and audit controls > retained-sample re-testing).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('real', '981', 'MFR-981');
select pg_temp.slice_fixture('real', '982', 'MFR-982');

create function pg_temp.produce(p text) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.id(p || '.owner'));
  perform pg_temp.accept(pg_temp.id(p || '.agreement'));
  perform public.commit_run(pg_temp.id(p || '.run'));
  perform pg_temp.act_as(pg_temp.id(p || '.operator'));
  perform public.acknowledge_guidelines(pg_temp.id(p || '.protocol'));
  perform public.log_production(pg_temp.id(p || '.run'), gen_random_uuid(), now() - interval '1 hour',
    '{"temp": {"value": 25}, "thickness": {"value": 100}}');
  reset role;
end $$;

select plan(30);

-- Manual tasks: only a designer adds them.
select pg_temp.act_as(pg_temp.id('981.owner'));
select throws_ok($$select public.add_checklist_item(pg_temp.id('981.assignment'), null, null, 'Send the safety data sheet', '', null, true)$$,
  '42501', 'only Datafield designers add checklist tasks', 'a manufacturer cannot add checklist tasks');
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_ok($$select public.add_checklist_item(pg_temp.id('981.assignment'), pg_temp.id('982.run'), null, 'x', '', null, false)$$,
  '23514', 'the run is not part of this assignment', 'a task cannot point at another assignment''s run');
insert into t select 'task', public.add_checklist_item(pg_temp.id('981.assignment'), null, null,
  'Send the safety data sheet', 'Upload the current SDS for the coating.', current_date + 7, true);
insert into t select 'plain', public.add_checklist_item(pg_temp.id('981.assignment'), null, null,
  'Confirm storage room humidity logger is on', '', null, false);
reset role;
select is((select status::text || ':' || requires_proof from public.checklist_items where id = pg_temp.id('task')),
  'open:true', 'the designer''s task is open and asks for proof');

-- Visibility: the company sees its own tasks only.
select pg_temp.act_as(pg_temp.id('981.operator'));
select is((select count(*)::int from public.checklist_items), 2, 'a manufacturer sees its own tasks');
select pg_temp.act_as(pg_temp.id('982.owner'));
select is((select count(*)::int from public.checklist_items), 0, 'another manufacturer sees none of them');
select throws_ok($$select public.complete_checklist_item(pg_temp.id('plain'), '')$$, 'P0002', 'task not found',
  'another manufacturer cannot complete them');
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select is((select count(*)::int from public.checklist_items), 2, 'Datafield staff see every task');

-- Proof: required before completion, and only once the file has arrived.
select pg_temp.act_as(pg_temp.id('981.operator'));
select throws_ok($$select public.complete_checklist_item(pg_temp.id('task'), '')$$, 'P0001', 'upload the proof first',
  'a task that asks for proof cannot be completed without it');
select throws_ok($$select public.register_checklist_proof(pg_temp.id('task'), 'sds.exe', 'application/x-msdownload', 100, repeat('a', 64))$$,
  '23514', 'upload a PDF, JPEG or PNG', 'only PDF, JPEG or PNG proofs');
select ok(public.register_checklist_proof(pg_temp.id('task'), 'sds.pdf', 'application/pdf', 1234, repeat('a', 64))
  like pg_temp.id('981.assignment')::text || '/%', 'the proof goes under the assignment, at a random path');
select throws_ok($$select public.confirm_checklist_proof(pg_temp.id('task'))$$, 'P0001', 'the file has not arrived yet',
  'a proof that has not arrived is not confirmed');
reset role;
insert into storage.objects (bucket_id, name, metadata)
select 'checklist-proofs', proof_path, '{"size": 1234}' from public.checklist_items where id = pg_temp.id('task');
select pg_temp.act_as(pg_temp.id('981.operator'));
select isnt(public.confirm_checklist_proof(pg_temp.id('task')), null, 'once stored at the right size, the proof is confirmed');
select lives_ok($$select public.complete_checklist_item(pg_temp.id('task'), 'Current SDS, rev 4')$$, 'then the task is completed');
select throws_ok($$select public.register_checklist_proof(pg_temp.id('task'), 'other.pdf', 'application/pdf', 10, repeat('b', 64))$$,
  'P0001', 'this task is already closed', 'a completed task''s proof can''t be replaced');
select lives_ok($$select public.complete_checklist_item(pg_temp.id('plain'), '')$$, 'a task without proof completes directly');
reset role;
select is((select array_agg(status::text order by title) from public.checklist_items), array['done', 'done'],
  'both tasks are done');
select throws_ok($$delete from public.checklist_items$$, 'P0001', null, 'checklist history cannot be deleted');

-- Not applicable: a designer, with a reason.
select pg_temp.act_as(pg_temp.id('df_designer'));
insert into t select 'na', public.add_checklist_item(pg_temp.id('982.assignment'), pg_temp.id('982.run'), null, 'Re-photograph panel', '', null, false);
select throws_ok($$select public.mark_checklist_item_not_applicable(pg_temp.id('na'), ' ')$$, '23514', 'give a reason',
  'closing a task as not applicable needs a reason');
select lives_ok($$select public.mark_checklist_item_not_applicable(pg_temp.id('na'), 'Run cancelled by agreement')$$,
  'a designer closes it as not applicable');
reset role;

-- Retained samples: off by default; with 1 in 1 every produced run is picked.
select pg_temp.produce('981');
select is((select count(*)::int from public.checklist_items where kind = 'retained_sample'), 0,
  'no retained-sample share set: no run is picked');
select pg_temp.act_as(pg_temp.id('981.owner'));
select throws_ok($$select public.set_retained_sample_rate(pg_temp.id('982.program'), 1)$$, '42501',
  'only Datafield designers set the retained-sample share', 'a manufacturer cannot set the share');
select pg_temp.act_as(pg_temp.id('df_designer'));
select lives_ok($$select public.set_retained_sample_rate(pg_temp.id('982.program'), 1)$$, 'a designer sets 1 in 1');
reset role;
select pg_temp.produce('982');
select is((select title || ':' || requires_proof from public.checklist_items where kind = 'retained_sample'),
  'Ship retained sample FB-982-R001-S01 to Datafield:true', 'the picked run gets a ship-the-sample task with proof');
select is((select kind::text || ':' || status::text from public.audits where run_id = pg_temp.id('982.run')),
  'retained_sample:open', 'and an open retained-sample audit');
select pg_temp.act_as(pg_temp.id('982.operator'));
select is((select count(*)::int from public.checklist_items where kind = 'retained_sample'), 1,
  'the manufacturer sees the shipping task');
reset role;

-- Performance history: Datafield only, real programs only.
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select is((select public.manufacturer_performance(pg_temp.id('982.org')) ->> 'runs_produced'), '1',
  'performance history counts the manufacturer''s produced runs');
select is((select public.manufacturer_performance(pg_temp.id('982.org')) ->> 'audits_open'), '1',
  'and its open audits (the retained-sample pick)');
select is((select jsonb_array_length(public.manufacturer_performance(pg_temp.id('982.org')) -> 'recent_audits')), 1,
  'with the recent audit listed');
select pg_temp.act_as(pg_temp.id('982.owner'));
select throws_ok($$select public.manufacturer_performance(pg_temp.id('982.org'))$$, '42501', 'not allowed',
  'a manufacturer cannot see performance history, not even its own');
reset role;
update public.programs set program_type = 'synthetic', expert_verification = false where id = pg_temp.id('982.program');
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select is((select public.manufacturer_performance(pg_temp.id('982.org')) ->> 'runs_produced'), '0',
  'synthetic programs never count towards a partner''s record');
reset role;

select * from finish();
rollback;
