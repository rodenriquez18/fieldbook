-- M3.1/M3.2 Programs, protocols, predictions, qualification, agreements, assignments.
-- QA-002 (confidential fields never returned to manufacturers), QA-004 (published protocol locked),
-- QA-038 (locked prediction), QA-051 (hard blockers), QA-052 (escalation needs two people).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '901', 'MFR-901');
select pg_temp.slice_fixture('synthetic', '902', 'MFR-902');

select plan(33);

-- ===================== QA-002: confidential data =====================
select pg_temp.act_as(pg_temp.id('901.operator'));
select is((select count(*)::int from public.programs), 1, 'an operator sees only the program they are assigned to');
select is((select count(*)::int from public.program_confidential), 0, 'QA-002: an operator reads no confidential objective');
select is((select count(*)::int from public.model_predictions), 0, 'QA-002: an operator reads no model predictions');
select is((select count(*)::int from public.protocol_versions), 1, 'an operator reads the published protocol of their program');
select is((select count(*)::int from public.variables), 5, 'an operator reads that protocol''s variables');
select is((select count(*)::int from public.agreements), 1, 'an operator sees only their own company''s agreement');
select is((select count(*)::int from public.assignments where organization_id = pg_temp.id('902.org')), 0,
  'an operator never sees another company''s assignment');
select is((select count(*)::int from public.program_qualifications), 1, 'an operator sees only their own qualification');
reset role;

select pg_temp.act_as(pg_temp.id('901.owner'));
select is((select count(*)::int from public.program_confidential), 0, 'QA-002: a company owner reads no confidential objective');
select is((select count(*)::int from public.model_predictions), 0, 'QA-002: a company owner reads no model predictions');
reset role;

-- A draft version of an assigned program stays hidden from the manufacturer.
insert into public.protocol_versions (program_id, version) values (pg_temp.id('901.program'), 2);
select pg_temp.act_as(pg_temp.id('901.operator'));
select is((select count(*)::int from public.protocol_versions), 1, 'draft protocol versions are hidden from manufacturers');
reset role;

select pg_temp.act_as(pg_temp.id('df_reviewer'));
select is((select count(*)::int from public.program_confidential), 2, 'Datafield staff read the confidential objective');
select throws_like($$ insert into public.programs (code, name, program_type) values ('903', 'x', 'synthetic') $$,
  '%row-level security%', 'a reviewer who is not a designer can''t create programs');
reset role;

select pg_temp.act_as(pg_temp.id('901.operator'));
update public.programs set name = 'changed' where code = '901';
reset role;
select is((select name from public.programs where code = '901'), 'Synthetic test program 901',
  'a manufacturer can''t change a program (row-level security matches no row)');

-- ===================== QA-004: a published protocol is locked =====================
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ update public.protocol_versions set safety_stop = 'changed' where id = pg_temp.id('901.protocol') $$,
  '%published and locked%', 'QA-004: a published protocol version can''t be edited');
select throws_like($$ insert into public.variables (protocol_version_id, key, name, role, data_type, stage)
                      values (pg_temp.id('901.protocol'), 'extra', 'Extra', 'observed', 'text', 'observation') $$,
  '%published and locked%', 'QA-004: no variable can be added to a published version');
select throws_like($$ update public.variables set tolerance = 99 where protocol_version_id = pg_temp.id('901.protocol') $$,
  '%published and locked%', 'QA-004: a published version''s variables can''t change');
select throws_like($$ delete from public.design_conditions where protocol_version_id = pg_temp.id('901.protocol') $$,
  '%published and locked%', 'QA-004: a published version''s conditions can''t be removed');
select lives_ok($$ insert into public.variables (protocol_version_id, key, name, role, data_type, stage)
                   select id, 'extra', 'Extra', 'observed', 'text', 'observation' from public.protocol_versions
                    where program_id = pg_temp.id('901.program') and version = 2 $$,
  'QA-004: edits go into a new draft version');
select throws_like($$ select public.publish_protocol_version(
                        (select id from public.protocol_versions where program_id = pg_temp.id('901.program') and version = 2)) $$,
  '%design check failed%', 'publishing checks the design (a version with no conditions is refused)');

-- ===================== QA-038: locked predictions =====================
select throws_like($$ update public.model_predictions set response = 'rewritten' where id = pg_temp.id('901.prediction') $$,
  '%locked%', 'QA-038: a locked prediction can''t be edited');
reset role;
select throws_like($$ delete from public.model_predictions where id = pg_temp.id('901.prediction') $$,
  '%locked%', 'QA-038: a locked prediction can''t be deleted, even by the database owner');
select pg_temp.act_as(pg_temp.id('df_designer'));
select lives_ok($$ insert into public.model_predictions (program_id, protocol_version_id, provider, model_id, prompt, predictions, rubric_version)
                   values (pg_temp.id('901.program'), pg_temp.id('901.protocol'), 'synthetic', 'm2', 'again?', '{}', 'demo-1') $$,
  'QA-038: a later prediction is a new record');
select matches(public.lock_model_prediction((select id from public.model_predictions where model_id = 'm2')),
  '^[0-9a-f]{64}$', 'locking stores a SHA-256 of the prediction');
reset role;

-- ===================== QA-051 / QA-052: qualification =====================
select throws_like($$ insert into public.qualification_items (qualification_id, label, kind, status, escalation_reason, escalated_by, second_approver)
                      values (pg_temp.id('901.qualification'), 'Fume extraction', 'hard_blocker', 'escalated', 'urgent',
                              pg_temp.id('df_designer'), pg_temp.id('df_reviewer')) $$,
  '%qualification_items_check%', 'QA-051: a hard blocker can never be escalated');
select throws_like($$ insert into public.qualification_items (qualification_id, label, kind, status, escalation_reason, escalated_by)
                      values (pg_temp.id('901.qualification'), 'Spare gauge', 'conditional', 'escalated', 'ok', pg_temp.id('df_designer')) $$,
  '%qualification_items_check%', 'QA-052: an escalation without a second approver is refused');
select lives_ok($$ insert into public.qualification_items (qualification_id, label, kind, status, escalation_reason, escalated_by, second_approver)
                   values (pg_temp.id('901.qualification'), 'Spare gauge', 'conditional', 'escalated', 'one gauge is enough for the pilot',
                           pg_temp.id('df_designer'), pg_temp.id('df_reviewer')) $$,
  'QA-052: a conditional item is escalated with a reason and two people');
insert into public.qualification_items (qualification_id, label, kind) values (pg_temp.id('902.qualification'), 'Ventilation', 'hard_blocker');
select is((select status::text from public.program_qualifications where id = pg_temp.id('902.qualification')), 'in_progress',
  'opening a hard blocker reopens a passed qualification');
select throws_like($$ update public.program_qualifications set status = 'passed', decided_at = now() where id = pg_temp.id('902.qualification') $$,
  '%can''t pass while items are open%', 'QA-051: a qualification can''t pass with an open hard blocker');

-- ===================== Agreements =====================
select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.accept_agreement(pg_temp.id('901.agreement')) $$,
  '%only the company owner%', 'an operator can''t accept the agreement');
reset role;
select pg_temp.act_as(pg_temp.id('902.owner'));
select throws_like($$ select public.accept_agreement(pg_temp.id('901.agreement')) $$,
  '%only the company owner%', 'another company''s owner can''t accept it');
reset role;
select pg_temp.act_as(pg_temp.id('901.owner'));
select isnt(public.accept_agreement(pg_temp.id('901.agreement')), null, 'the company owner accepts the agreement');
reset role;
select throws_like($$ update public.agreements set rate_per_run_minor = 1 where id = pg_temp.id('901.agreement') $$,
  '%accepted and is locked%', 'an accepted agreement version is locked');

select * from finish();
rollback;
