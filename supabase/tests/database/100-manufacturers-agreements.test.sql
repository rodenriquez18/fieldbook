-- M5 Manufacturers and agreements.
-- QA-032 (unqualified manufacturer blocked, or escalated with a second approver), QA-051 (hard
-- blockers never overridden), QA-052 (every conditional override is an escalation with two
-- people; alternative method also needs an expert), QA-025 (amendment: versions and continuation
-- rules), QA-061 (pending amendment never blocks recording; only earnings and release wait),
-- re-qualification, clickwrap fingerprint, RLS for the new tables.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '951', 'MFR-951');

-- A second designer, an admin, and the new manufacturer with its people.
do $$
declare
  v uuid;
  v_org uuid := pg_temp.create_org('manufacturer', 'MFR-960');
begin
  insert into t values ('960', v_org);
  v := pg_temp.create_user('designer2@datafield.example.test');
  perform pg_temp.add_member(v, pg_temp.id('df'), '{program_designer}');
  insert into t values ('df_designer2', v);
  v := pg_temp.create_user('admin@datafield.example.test');
  perform pg_temp.add_member(v, pg_temp.id('df'), '{admin}');
  insert into t values ('df_admin', v);
  v := pg_temp.create_user('owner@mfr-960.example.test');
  perform pg_temp.add_member(v, v_org, '{company_owner}');
  insert into t values ('960.owner', v);
  v := pg_temp.create_user('supervisor@mfr-960.example.test');
  perform pg_temp.add_member(v, v_org, '{supervisor}');
  insert into t values ('960.supervisor', v);
  v := pg_temp.create_user('operator@mfr-960.example.test');
  perform pg_temp.add_member(v, v_org, '{operator}');
  insert into t values ('960.operator', v);
  -- Planned, unallocated runs of program 951.
  for i in 2..6 loop
    insert into public.runs (program_id, protocol_version_id, design_condition_id, run_number)
    values (pg_temp.id('951.program'), pg_temp.id('951.protocol'), pg_temp.id('951.condition'), i)
    returning id into v;
    insert into t values ('run' || i, v);
  end loop;
end $$;

create function pg_temp.item(p_req text) returns uuid
language sql stable as $$
  select qi.id from public.qualification_items qi
    join public.program_qualifications q on q.id = qi.qualification_id
   where q.organization_id = pg_temp.id('960') and qi.requirement = p_req
   order by qi.id limit 1;
$$;
create function pg_temp.item_status(p_req text) returns text
language sql stable as $$ select status::text from public.qualification_items where id = pg_temp.item(p_req); $$;
create function pg_temp.q_status() returns text
language sql stable as $$
  select status::text from public.program_qualifications where organization_id = pg_temp.id('960');
$$;
grant execute on function pg_temp.item(text), pg_temp.item_status(text), pg_temp.q_status() to authenticated;

select plan(85);

-- ===================== Checklist and a locked assignment (QA-032) =====================
select pg_temp.act_as(pg_temp.id('960.owner'));
select throws_like($$ select public.generate_qualification(pg_temp.id('951.program'), pg_temp.id('960')) $$,
  '%only Tenkara designers%', 'a manufacturer can''t start its own qualification');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select public.set_required_data_uses(pg_temp.id('951.program'), '{ai_training}');
select isnt(public.generate_qualification(pg_temp.id('951.program'), pg_temp.id('960')), null,
  'a designer generates the eligibility checklist');
select is((select count(*)::int from public.qualification_items qi join public.program_qualifications q on q.id = qi.qualification_id
            where q.organization_id = pg_temp.id('960')), 9, 'the checklist has the nine spec requirements');
select is((select array_agg(requirement order by requirement) from public.qualification_items qi
             join public.program_qualifications q on q.id = qi.qualification_id
            where q.organization_id = pg_temp.id('960') and qi.kind = 'hard_blocker'),
  array['agreement', 'calibration', 'data_rights', 'equipment', 'personnel', 'safety', 'storage'],
  'the seven hard blockers follow the spec table');
select lives_ok($$ insert into t select 'assignment', public.create_assignment(pg_temp.id('951.program'), pg_temp.id('960'),
                     pg_temp.id('951.protocol'), 500000) $$, 'a designer assigns the program before qualification');
select lives_ok($$ select public.allocate_run(pg_temp.id(x), pg_temp.id('assignment')) from unnest(array['run2','run3','run4','run5','run6']) x $$,
  'runs are allocated to the assignment');
reset role;

select pg_temp.act_as(pg_temp.id('960.owner'));
select throws_like($$ select public.commit_run(pg_temp.id('run2')) $$,
  '%qualification for this program has not passed%', 'QA-032: an unqualified manufacturer can''t start a run');
reset role;

-- Direct writes are gone: only the functions change the checklist.
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ update public.qualification_items set status = 'passed' where id = pg_temp.item('safety') $$,
  '%permission denied%', 'designers can''t write checklist items directly');
select throws_like($$ insert into public.agreements (program_id, organization_id, version, currency, rate_per_run_minor)
                      values (pg_temp.id('951.program'), pg_temp.id('960'), 9, 'USD', 1) $$,
  '%permission denied%', 'agreements are generated, not inserted');

-- ===================== QA-051: hard blockers have no override path =====================
select throws_like($$ select public.request_escalation(pg_temp.item('safety'), 'urgent pilot') $$,
  '%hard blockers can''t be overridden%', 'QA-051: the safety assessment can''t be escalated');
select throws_like($$ select public.request_escalation(pg_temp.item('agreement'), 'will sign later') $$,
  '%hard blockers can''t be overridden%', 'QA-051: an unsigned agreement can''t be escalated');
select throws_like($$ select public.request_escalation(pg_temp.item('equipment'), 'close enough') $$,
  '%hard blockers can''t be overridden%', 'QA-051: unsuitable equipment can''t be escalated');
select throws_like($$ select public.decide_qualification_item(pg_temp.item('safety'), 'passed', 'ok') $$,
  '%safety contact signs off%', 'a designer can''t pass the safety assessment for the manufacturer');
select throws_like($$ select public.decide_qualification_item(pg_temp.item('calibration'), 'passed', 'ok') $$,
  '%checked from its records%', 'calibration is checked from records, not decided by hand');
select throws_like($$ select public.decide_qualification_item(pg_temp.item('device'), 'escalated', 'ok') $$,
  '%escalation with a second approver%', 'QA-052: escalated is never set by hand');
reset role;
select throws_like($$ update public.qualification_items set status = 'escalated', escalation_reason = 'x',
                        escalated_by = pg_temp.id('df_designer'), second_approver = pg_temp.id('df_designer2')
                      where id = pg_temp.item('storage') $$,
  '%qualification_items_check%', 'QA-051: even the database owner can''t escalate a hard blocker');

-- ===================== The manufacturer's records satisfy items =====================
select pg_temp.act_as(pg_temp.id('960.operator'));
select throws_like($$ select public.sign_off_safety(pg_temp.item('safety'), '') $$,
  '%company owner or a supervisor%', 'an operator can''t sign off safety');
select throws_like($$ select public.save_equipment(pg_temp.id('960'), null, '{"name": "Gauge"}') $$,
  '%company owner, a supervisor%', 'an operator can''t edit the equipment register');
reset role;
select pg_temp.act_as(pg_temp.id('960.supervisor'));
select isnt(public.sign_off_safety(pg_temp.item('safety'), 'ventilation checked'), null, 'the supervisor signs off safety');
select lives_ok($$ select public.save_capabilities(pg_temp.id('960'), '{"categories": ["coatings"], "batch_min": 1,
                     "batch_max": 50, "batch_unit": "kg", "storage_conditions": ["25 °C / 60 % RH"], "safety_contact": "Ana"}') $$,
  'the supervisor saves the capability profile');
select lives_ok($$ insert into t select 'gauge', public.save_equipment(pg_temp.id('960'), null, jsonb_build_object(
                     'name', 'Thickness gauge', 'model', 'TG-1', 'precision', '±1 µm', 'calibration_certificate', 'CAL-2026-01',
                     'calibration_valid_until', (current_date + 30)::text)) $$, 'the supervisor registers calibrated equipment');
select is(pg_temp.item_status('calibration'), 'passed', 'calibration passes from the in-date certificate');
select throws_like($$ select public.record_device_check(pg_temp.id('960'), '{"devices": "Pixel 7", "camera_available": true,
                        "production_signal": "good", "storage_signal": "weak", "photography_allowed": false,
                        "test_capture_ok": true, "test_upload_ok": true}') $$,
  '%device_checks_check%', 'no photography without naming an alternative location');
select lives_ok($$ select public.record_device_check(pg_temp.id('960'), '{"devices": "Pixel 7", "camera_available": true,
                     "production_signal": "good", "storage_signal": "weak", "photography_allowed": false,
                     "photo_alternative": "packing room next door", "test_capture_ok": true, "test_upload_ok": true}') $$,
  'the supervisor records the device and connectivity check');
select is(pg_temp.item_status('device'), 'passed', 'the device check passes');
select is(pg_temp.item_status('photography'), 'open', 'photography stays open: it isn''t allowed in the work area');
reset role;
select pg_temp.act_as(pg_temp.id('960.operator'));
select isnt(public.acknowledge_guidelines(pg_temp.id('951.protocol')), null, 'the operator acknowledges the guidelines');
select is(pg_temp.item_status('personnel'), 'passed', 'trained personnel pass once an operator acknowledged');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select lives_ok($$ select public.decide_qualification_item(pg_temp.item('equipment'), 'passed', 'TG-1 suits the protocol');
                   select public.decide_qualification_item(pg_temp.item('storage'), 'passed', 'chamber confirmed') $$,
  'a designer passes equipment suitability and storage');
select is(pg_temp.q_status(), 'in_progress', 'still not qualified: agreement and photography are open');

-- ===================== QA-052: a conditional override is an escalation with two people =====================
select throws_like($$ select public.request_escalation(pg_temp.item('photography'), '  ') $$,
  '%needs a reason%', 'QA-052: an escalation needs a reason');
select lives_ok($$ insert into t select 'esc_photo', public.request_escalation(pg_temp.item('photography'),
                     'photos taken in the packing room next door') $$, 'a designer requests an escalation');
select throws_like($$ select public.decide_escalation(pg_temp.id('esc_photo'), true, 'fine') $$,
  '%second person%', 'QA-052: the requester can''t approve their own escalation');
reset role;
select pg_temp.act_as(pg_temp.id('960.owner'));
select throws_like($$ select public.decide_escalation(pg_temp.id('esc_photo'), true, 'fine') $$,
  '%only Tenkara designers or admins%', 'a manufacturer can''t approve an escalation');
select is_empty($$ select id from public.escalations $$, 'manufacturers don''t see Tenkara''s escalations');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer2'));
select lives_ok($$ select public.decide_escalation(pg_temp.id('esc_photo'), true, 'agreed alternative location') $$,
  'QA-052: a second designer approves the escalation');
select results_eq($$ select status::text, escalated_by, second_approver from public.qualification_items where id = pg_temp.item('photography') $$,
  $$ values ('escalated', pg_temp.id('df_designer'), pg_temp.id('df_designer2')) $$,
  'QA-032: the item is recorded as escalated with both people');
reset role;

-- ===================== Agreement: generated, frozen, accepted (clickwrap) =====================
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ select public.generate_agreement(pg_temp.id('951.program'), pg_temp.id('960'),
                        (select id from public.agreement_templates limit 1), '{"currency": "USD", "rate_per_run_minor": 100000}') $$,
  '%only Tenkara admins%', 'a designer can''t generate an agreement');
reset role;
select pg_temp.act_as(pg_temp.id('df_admin'), 'aal1');
select throws_like($$ select public.generate_agreement(pg_temp.id('951.program'), pg_temp.id('960'),
                        (select id from public.agreement_templates limit 1), '{"currency": "USD", "rate_per_run_minor": 100000}') $$,
  '%only Tenkara admins%', 'an admin without two-step sign-in can''t generate an agreement');
reset role;
select pg_temp.act_as(pg_temp.id('df_admin'));
select lives_ok($$ insert into t select 'v1', public.generate_agreement(pg_temp.id('951.program'), pg_temp.id('960'),
                     (select id from public.agreement_templates where name = 'Standard data production agreement' order by version desc limit 1),
                     '{"currency": "USD", "rate_per_run_minor": 100000, "payment_terms": "per_verified_run", "runs_assigned": 5,
                       "permitted_uses": ["evaluation", "ai_training"], "payment_due_days": 30}') $$,
  'an admin generates version 1 from the template');
select ok((select terms_text like 'SYNTHETIC DEMO AGREEMENT%' and terms_text like '%Tenkara entity (to be confirmed)%'
                  and terms_text like '%Ai Training: allowed%' and terms_text like '%Sublicensing: not allowed%'
                  and terms_text like '%USD 1,000.00%' and terms_text like '%[TO BE PROVIDED BY LEGAL]%'
             from public.agreements where id = pg_temp.id('v1')),
  'the frozen text fills in the terms, keeps legal placeholders and marks the synthetic program');
select matches((select terms_sha256 from public.agreements where id = pg_temp.id('v1')), '^[0-9a-f]{64}$',
  'the version has a SHA-256 fingerprint');
reset role;
select pg_temp.act_as(pg_temp.id('960.owner'));
select throws_like($$ select public.accept_agreement(pg_temp.id('v1'), 'Ana Cruz', 'Owner', repeat('0', 64), '1.2.3.4', 'ua') $$,
  '%not the current text%', 'accepting needs the fingerprint of the text that was read');
select throws_like($$ select public.accept_agreement(pg_temp.id('v1'), '', 'Owner',
                        (select terms_sha256 from public.agreements where id = pg_temp.id('v1')), '1.2.3.4', 'ua') $$,
  '%full name and job title%', 'accepting needs a typed full name');
select isnt(public.accept_agreement(pg_temp.id('v1'), 'Ana Cruz', 'Managing director',
              (select terms_sha256 from public.agreements where id = pg_temp.id('v1')), '1.2.3.4', 'test browser'), null,
  'the company owner accepts version 1');
select results_eq($$ select full_name, job_title, version, ip_address, terms_sha256 = (select terms_sha256 from public.agreements where id = pg_temp.id('v1'))
                      from public.agreement_acceptances where agreement_id = pg_temp.id('v1') $$,
  $$ values ('Ana Cruz', 'Managing director', 1, '1.2.3.4', true) $$,
  'the acceptance records who, title, version, IP and fingerprint');
select is(pg_temp.q_status(), 'passed', 'QA-032: qualified once hard blockers pass and the conditional item was escalated');
select isnt(public.commit_run(pg_temp.id('run2')), null, 'the owner commits run 2 under version 1');
select isnt(public.commit_run(pg_temp.id('run3')), null, 'and run 3');
reset role;

-- ===================== Alternative measurement: expert plus second approver =====================
select pg_temp.act_as(pg_temp.id('df_designer'));
select lives_ok($$ select public.add_qualification_item((select id from public.program_qualifications where organization_id = pg_temp.id('960')),
                     'alt_measurement', 'Drawdown card instead of the wet-film gauge') $$, 'a designer adds an alternative method');
select is(pg_temp.q_status(), 'in_progress', 'a new open item reopens the qualification');
select lives_ok($$ insert into t select 'esc_alt', public.request_escalation(pg_temp.item('alt_measurement'), 'gauge on back order') $$,
  'an escalation is requested for the alternative method');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer2'));
select throws_like($$ select public.decide_escalation(pg_temp.id('esc_alt'), true, 'ok') $$,
  '%expert''s scientific approval%', 'QA-052: an alternative method needs an expert first');
reset role;
select pg_temp.act_as(pg_temp.id('df_expert'));
select lives_ok($$ select public.expert_approve_escalation(pg_temp.id('esc_alt'), 'equivalent within ±5 µm') $$,
  'an expert gives scientific approval');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer2'));
select lives_ok($$ select public.decide_escalation(pg_temp.id('esc_alt'), true, 'approved') $$, 'the second approver approves');
select is(pg_temp.q_status(), 'passed', 'qualified again');
reset role;

-- ===================== QA-025 / QA-061: amendment =====================
-- Run 2 is verified before the amendment arrives (as the review flow would leave it).
update public.runs set stage = 'produced', produced_at = now(), quality_status = 'verified' where id = pg_temp.id('run2');
select pg_temp.act_as(pg_temp.id('df_admin'));
select lives_ok($$ insert into t select 'v2', public.generate_agreement(pg_temp.id('951.program'), pg_temp.id('960'),
                     (select id from public.agreement_templates where name = 'Standard data production agreement' order by version desc limit 1),
                     '{"currency": "USD", "rate_per_run_minor": 150000, "payment_terms": "per_verified_run",
                       "permitted_uses": ["evaluation", "ai_training"]}') $$, 'an admin generates version 2 (an amendment)');
select is((select version from public.agreements where id = pg_temp.id('v2')), 2, 'the amendment is a new version');
reset role;
select ok(private.amendment_pending(pg_temp.id('951.program'), pg_temp.id('960')), 'the amendment is pending');
select private.record_earning(pg_temp.id('run2'));
select is_empty($$ select id from public.simulation_ledger_entries where run_id = pg_temp.id('run2') $$,
  'QA-061: earnings wait while the amendment is pending');
select pg_temp.act_as(pg_temp.id('df_designer'));
select lives_ok($$ insert into t select 'rel', public.create_release(pg_temp.id('951.program'), '0.1', false, 'test') $$,
  'a release is built while the amendment is pending');
select results_eq($$ select included, reason from public.release_items where release_id = pg_temp.id('rel') and run_id = pg_temp.id('run2') $$,
  $$ values (false, 'excluded while an agreement amendment is waiting for acceptance') $$,
  'QA-061: release eligibility waits while the amendment is pending');
reset role;
select pg_temp.act_as(pg_temp.id('960.owner'));
select throws_like($$ select public.commit_run(pg_temp.id('run4')) $$,
  '%amendment is waiting for acceptance%', 'QA-025: new runs wait until the amendment is accepted');
reset role;
select pg_temp.act_as(pg_temp.id('960.operator'));
select isnt(public.log_production(pg_temp.id('run3'), gen_random_uuid(), now(),
              '{"temp": {"value": 25}, "thickness": {"value": 100}}'), null,
  'QA-061: the operator still records production on a committed run while the amendment is pending');
reset role;
select results_eq($$ select rate_minor, terms_version from public.runs where id in (pg_temp.id('run2'), pg_temp.id('run3')) order by run_number $$,
  $$ values (100000::bigint, 1), (100000::bigint, 1) $$, 'QA-025: committed runs keep their version 1 terms');

select pg_temp.act_as(pg_temp.id('960.owner'));
select isnt(pg_temp.accept(pg_temp.id('v2')), null, 'the owner accepts the amendment');
select results_eq($$ select amount_minor from public.simulation_ledger_entries where run_id = pg_temp.id('run2') and kind = 'earned' $$,
  $$ values (100000::bigint) $$, 'QA-061: the waiting earning is recorded at the run''s locked rate once accepted');
select isnt(public.commit_run(pg_temp.id('run4')), null, 'new runs start after acceptance');
select results_eq($$ select rate_minor, terms_version from public.run_rate(pg_temp.id('run4')) $$,
  $$ values (150000::bigint, 2) $$, 'QA-025: a new run takes the amended terms');
reset role;

-- ===================== Run-level change needs both parties =====================
select throws_like($$ update public.runs set rate_minor = 150000 where id = pg_temp.id('run3') $$,
  '%run-level amendment%', 'QA-054: a committed run''s terms don''t change without both parties');
select pg_temp.act_as(pg_temp.id('df_admin'));
select lives_ok($$ insert into t select 'chg3', public.propose_run_terms(pg_temp.id('run3'), pg_temp.id('v2'));
                   insert into t select 'chg2', public.propose_run_terms(pg_temp.id('run2'), pg_temp.id('v2')) $$,
  'an admin proposes moving runs 2 and 3 to version 2');
reset role;
select pg_temp.act_as(pg_temp.id('960.supervisor'));
select throws_like($$ select public.accept_run_terms(pg_temp.id('chg3')) $$,
  '%only the company owner%', 'a supervisor can''t accept a run-level change');
reset role;
select pg_temp.act_as(pg_temp.id('960.owner'));
select lives_ok($$ select public.accept_run_terms(pg_temp.id('chg3')) $$, 'the owner accepts the change for run 3');
select results_eq($$ select rate_minor, terms_version from public.run_rate(pg_temp.id('run3')) $$,
  $$ values (150000::bigint, 2) $$, 'run 3 now has version 2 terms');
select throws_like($$ select public.accept_run_terms(pg_temp.id('chg2')) $$,
  '%already has earnings%', 'a run with recorded earnings keeps its terms');
reset role;

-- ===================== Withdrawn versions =====================
select pg_temp.act_as(pg_temp.id('df_admin'));
select lives_ok($$ insert into t select 'v3', public.generate_agreement(pg_temp.id('951.program'), pg_temp.id('960'),
                     (select id from public.agreement_templates where name = 'Standard data production agreement' order by version desc limit 1),
                     '{"currency": "USD", "rate_per_run_minor": 1}');
                   select public.withdraw_agreement(pg_temp.id('v3')) $$, 'an admin withdraws an unaccepted version');
select throws_like($$ select public.withdraw_agreement(pg_temp.id('v2')) $$,
  '%accepted and is locked%', 'an accepted version can''t be withdrawn');
reset role;
select ok(not private.amendment_pending(pg_temp.id('951.program'), pg_temp.id('960')), 'a withdrawn version isn''t pending');
select pg_temp.act_as(pg_temp.id('960.owner'));
select throws_like($$ select pg_temp.accept(pg_temp.id('v3')) $$, '%withdrawn%', 'a withdrawn version can''t be accepted');
reset role;

-- ===================== Re-qualification =====================
update public.equipment set calibration_valid_until = current_date - 1 where id = pg_temp.id('gauge');
select is(pg_temp.item_status('calibration'), 'open', 'an expired calibration reopens the item');
select is(pg_temp.q_status(), 'in_progress', 'and the qualification');
select pg_temp.act_as(pg_temp.id('960.owner'));
select throws_like($$ select public.commit_run(pg_temp.id('run5')) $$,
  '%not passed%', 'new runs pause until it passes again');
reset role;

-- ===================== RLS =====================
select pg_temp.act_as(pg_temp.id('951.owner'));
select is_empty($$ select id from public.equipment union all select id from public.device_checks
                   union all select id from public.agreements where organization_id = pg_temp.id('960') $$,
  'QA-001: another company sees none of this manufacturer''s records');
select is_empty($$ select id from public.agreement_templates $$, 'manufacturers don''t read templates');
reset role;
-- Regression: the worker and test fixtures insert agreements as the service role; the fingerprint
-- trigger must work for them too.
set local role service_role;
select lives_ok($$ insert into public.agreements (program_id, organization_id, version, currency, rate_per_run_minor)
                   values (pg_temp.id('951.program'), pg_temp.id('960'), 99, 'USD', 1) $$,
  'the service role can insert an agreement and it gets a fingerprint');
reset role;

select * from finish();
rollback;
