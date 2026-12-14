-- M11 Payments (database).
-- QA-016 (a double click approves one payment), QA-017 (paid data later invalidated: auditable
-- reconciliation), QA-026 (a verified safety abort earns the full rate), QA-027 (a deposit is offset
-- in the final payment), QA-030 (an operator without earnings visibility can't see contract values),
-- QA-040 (a deposit above the final earnings leaves a balance owed), QA-041 (a rate change after
-- production keeps the run's rate), QA-045 (non-approvers can't approve), QA-066 (release needs
-- finance, proof of transfer and a reference), QA-067 (the manufacturer is notified and confirms or
-- disputes), QA-069 (an invoice is required before approval), second approval, separation of
-- duties, pro rata for Incomplete runs, reversals, variances and duplicate bank references.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('real', '941', 'MFR-941');
select pg_temp.slice_fixture('real', '942', 'MFR-942');
select pg_temp.slice_fixture('real', '943', 'MFR-943', 'per_verified_run');
select pg_temp.slice_fixture('synthetic', '944', 'MFR-944');
select pg_temp.slice_fixture('synthetic', '945', 'MFR-945');
do $$
declare r record;
begin
  for r in select * from (values ('df_approver2', '{payment_approver}'), ('df_finance', '{finance}'), ('df_admin', '{admin}')) x (name, roles) loop
    insert into t values (r.name, pg_temp.create_user(replace(r.name, '_', '-') || '@datafield.example.test'));
    perform pg_temp.add_member(pg_temp.id(r.name), pg_temp.id('df'), r.roles::public.app_role[]);
  end loop;
end $$;

-- 941: deposit 30,000 and invoices required. 942: deposit 120,000 (more than it will earn).
update public.agreements set deposit_minor = 30000, invoice_required = true where id = pg_temp.id('941.agreement');
update public.agreements set deposit_minor = 120000 where id = pg_temp.id('942.agreement');

create function pg_temp.produce(p text) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.id(p || '.owner'));
  perform public.commit_run(pg_temp.id(p || '.run'));
  perform pg_temp.act_as(pg_temp.id(p || '.operator'));
  perform public.acknowledge_guidelines(pg_temp.id(p || '.protocol'));
  perform public.log_production(pg_temp.id(p || '.run'), gen_random_uuid(), now() - interval '1 hour',
    '{"temp": {"value": 25}, "thickness": {"value": 100}}');
  perform public.scan_sample('FB-' || p || '-R001-S01', 'camera');
  reset role;
end $$;
create function pg_temp.verify(p text, o public.run_outcome default 'successful') returns void language sql as $$
  select private.finalise_verification(pg_temp.id(p || '.run'), o);
$$;
-- Register, store and confirm a finance document as the given person.
create function pg_temp.doc(p_assignment uuid, p_payment uuid, p_kind public.payment_document_kind, p_actor uuid)
returns uuid language plpgsql as $$
declare v_id uuid; v_path text;
begin
  perform pg_temp.act_as(p_actor);
  select id, storage_path into v_id, v_path from public.register_payment_document(p_assignment, p_payment, p_kind,
    'doc.pdf', 'application/pdf', 1000, repeat('d', 64));
  reset role;
  insert into storage.objects (bucket_id, name, metadata) values ('finance-documents', v_path, '{"size": 1000}');
  perform pg_temp.act_as(p_actor);
  perform public.confirm_payment_document(v_id);
  reset role;
  return v_id;
end $$;
create function pg_temp.outstanding(p text) returns bigint language sql as $$
  select public.assignment_outstanding(pg_temp.id(p || '.assignment'));
$$;
grant execute on function pg_temp.outstanding(text) to authenticated, service_role;

do $$ declare p text; begin
  foreach p in array array['941', '942', '943', '944', '945'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p || '.owner'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
    perform pg_temp.accept(pg_temp.id(p || '.agreement'));
  end loop;
end $$;
reset role;

select plan(60);

-- ===================== Deposits become payable on acceptance =====================
select is(pg_temp.outstanding('941'), 30000::bigint, 'the deposit is payable once the agreement is accepted');

-- ===================== QA-045: only payment approvers =====================
select pg_temp.act_as(pg_temp.id('941.owner'));
select throws_like($$ select public.approve_payment(pg_temp.id('941.assignment'), 'key-941-a') $$, '%only payment approvers%',
  'QA-045: the company owner can''t approve through the API');
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select throws_like($$ select public.approve_payment(pg_temp.id('941.assignment'), 'key-941-a') $$, '%only payment approvers%',
  'QA-045: a reviewer can''t approve');
select pg_temp.act_as(pg_temp.id('df_finance'));
select throws_like($$ select public.approve_payment(pg_temp.id('941.assignment'), 'key-941-a') $$, '%only payment approvers%',
  'QA-045: finance can''t approve');
select pg_temp.act_as(pg_temp.id('df_approver'), 'aal1');
select throws_like($$ select public.approve_payment(pg_temp.id('941.assignment'), 'key-941-a') $$, '%two-step sign-in%',
  'QA-045: an approver without two-step sign-in can''t approve');

-- ===================== QA-069: invoice first =====================
select pg_temp.act_as(pg_temp.id('df_approver'));
select throws_like($$ select public.approve_payment(pg_temp.id('941.assignment'), 'key-941-a') $$, '%requires an invoice%',
  'QA-069: without the invoice the payment can''t be approved');
reset role;
select pg_temp.act_as(pg_temp.id('941.operator'));
select throws_like($$ select * from public.register_payment_document(pg_temp.id('941.assignment'), null, 'invoice', 'i.pdf', 'application/pdf', 10, repeat('a', 64)) $$,
  '%company owner uploads invoices%', 'only the company owner uploads invoices');
reset role;
insert into t values ('inv1', pg_temp.doc(pg_temp.id('941.assignment'), null, 'invoice', pg_temp.id('941.owner')));

-- ===================== QA-016: one payment per click; second approval =====================
select pg_temp.act_as(pg_temp.id('df_approver'));
insert into t select 'pay1', public.approve_payment(pg_temp.id('941.assignment'), 'key-941-a');
select is(public.approve_payment(pg_temp.id('941.assignment'), 'key-941-a'), pg_temp.id('pay1'),
  'QA-016: a second click with the same key returns the same payment');
select throws_like($$ select public.approve_payment(pg_temp.id('941.assignment'), 'key-941-b') $$, '%nothing is payable%',
  'and a new key finds nothing more to pay');
reset role;
select results_eq($$ select count(*)::int, min(amount_minor), min(status::text) from public.payments where assignment_id = pg_temp.id('941.assignment') $$,
  $$ values (1, 30000::bigint, 'awaiting_second_approval') $$,
  'QA-016: one payment for the deposit; with no threshold set, it needs a second approver');
select pg_temp.act_as(pg_temp.id('df_approver'));
select throws_like($$ select public.second_approve_payment(pg_temp.id('pay1')) $$, '%second approver, not the first%',
  'the first approver can''t give the second approval');
select pg_temp.act_as(pg_temp.id('df_approver2'));
select lives_ok($$ select public.second_approve_payment(pg_temp.id('pay1')) $$, 'a second approver approves');
reset role;
select is((select amount_minor from public.ledger_entries where idempotency_key = 'approved:' || pg_temp.id('pay1')), 30000::bigint,
  'the approval is in the ledger');

-- ===================== QA-066: release =====================
select pg_temp.act_as(pg_temp.id('df_approver2'));
select throws_like($$ select public.release_payment(pg_temp.id('pay1'), gen_random_uuid(), 'REF-1') $$, '%only finance%',
  'QA-066: a non-finance user can''t release');
select pg_temp.act_as(pg_temp.id('df_finance'), 'aal1');
select throws_like($$ select public.release_payment(pg_temp.id('pay1'), gen_random_uuid(), 'REF-1') $$, '%only finance%',
  'finance without two-step sign-in can''t release');
select pg_temp.act_as(pg_temp.id('df_finance'));
select throws_like($$ select public.release_payment(pg_temp.id('pay1'), gen_random_uuid(), 'REF-941-1') $$, '%proof of transfer%',
  'QA-066: release without proof of transfer is refused');
reset role;
insert into t values ('proof1', pg_temp.doc(pg_temp.id('941.assignment'), pg_temp.id('pay1'), 'proof_of_transfer', pg_temp.id('df_finance')));
select pg_temp.act_as(pg_temp.id('df_finance'));
select throws_like($$ select public.release_payment(pg_temp.id('pay1'), pg_temp.id('proof1'), '  ') $$, '%reference%',
  'QA-066: release without the bank reference is refused');
select lives_ok($$ select public.release_payment(pg_temp.id('pay1'), pg_temp.id('proof1'), 'REF-941-1') $$,
  'finance releases with proof and reference');
select lives_ok($$ select public.release_payment(pg_temp.id('pay1'), pg_temp.id('proof1'), 'REF-941-1') $$,
  'a repeated release changes nothing');
reset role;
select results_eq($$ select status::text, released_by from public.payments where id = pg_temp.id('pay1') $$,
  $$ values ('released', pg_temp.id('df_finance')) $$, 'the payment is Released');
select is((select count(*)::int from public.ledger_entries where idempotency_key like 'released:' || pg_temp.id('pay1') || '%'), 1,
  'released once in the ledger');

-- ===================== QA-067: notice, email, confirmation =====================
select is((select count(*)::int from public.org_notices where payment_id = pg_temp.id('pay1') and kind = 'payment_released'), 1,
  'QA-067: the manufacturer gets an in-app notice');
select is((select count(*)::int from public.jobs where type = 'notify.email'), 1, 'QA-067: and an email is queued');
set local role service_role;
select is((select public.notice_to_email((select id from public.org_notices where payment_id = pg_temp.id('pay1'))) -> 'emails'),
  '["owner@mfr-941.example.test"]'::jsonb, 'the email goes to the company owner only');
reset role;
select pg_temp.act_as(pg_temp.id('941.operator'));
select is((select count(*)::int from public.org_notices), 0, 'an operator without earnings visibility doesn''t see it');
select throws_like($$ select public.confirm_payment(pg_temp.id('pay1'), 30000) $$, '%payment not found%', 'nor confirm it');
select pg_temp.act_as(pg_temp.id('941.owner'));
select lives_ok($$ select public.confirm_payment(pg_temp.id('pay1'), 30000) $$, 'QA-067: the owner confirms receipt');
reset role;
select is((select status::text from public.payments where id = pg_temp.id('pay1')), 'confirmed', 'the payment is Confirmed');

-- ===================== QA-027: the deposit is offset in the final payment =====================
select pg_temp.produce('941');
select pg_temp.verify('941');
select is(pg_temp.outstanding('941'), 70000::bigint, 'QA-027: the final payment is earnings minus the deposit');
reset role;
insert into t values ('inv2', pg_temp.doc(pg_temp.id('941.assignment'), null, 'invoice', pg_temp.id('941.owner')));
select pg_temp.act_as(pg_temp.id('df_admin'));
select lives_ok($$ select public.set_second_approval_threshold('USD', 500000) $$, 'an admin sets the second-approval threshold');
select pg_temp.act_as(pg_temp.id('df_approver'));
insert into t select 'pay2', public.approve_payment(pg_temp.id('941.assignment'), 'key-941-final');
reset role;
select results_eq($$ select amount_minor, status::text, invoice_document_id from public.payments where id = pg_temp.id('pay2') $$,
  $$ values (70000::bigint, 'approved', pg_temp.id('inv2')) $$, 'QA-027: 70,000 approved (under the threshold: one approver)');

-- ===================== QA-030: earnings visibility =====================
select pg_temp.act_as(pg_temp.id('941.operator'));
select throws_like($$ select rate_minor from public.runs $$, '%permission denied%', 'QA-030: an operator can''t read run rates');
select throws_like($$ select contract_value_minor from public.assignments $$, '%permission denied%', 'QA-030: nor contract values');
select is((select count(*)::int from public.run_rate(pg_temp.id('941.run'))) + (select count(*)::int from public.agreements)
          + (select count(*)::int from public.ledger_entries) + (select count(*)::int from public.payments), 0,
  'QA-030: no rate, agreement, earnings or payments reach the operator');
select is((select count(*)::int from public.runs), 1, 'the operator still sees the run itself');
select pg_temp.act_as(pg_temp.id('941.owner'));
select is((select rate_minor from public.run_rate(pg_temp.id('941.run'))), 100000::bigint, 'the owner sees the rate');
select lives_ok($$ select public.set_earnings_visibility(pg_temp.id('941.org'), true) $$, 'the owner switches visibility on');
select pg_temp.act_as(pg_temp.id('941.operator'));
select throws_like($$ select public.set_earnings_visibility(pg_temp.id('941.org'), false) $$, '%only the company owner%',
  'an operator can''t change it');
select is((select rate_minor from public.run_rate(pg_temp.id('941.run'))), 100000::bigint, 'now the operator sees it');

-- ===================== QA-041: a later rate change keeps the run's rate =====================
reset role;
insert into public.agreements (program_id, organization_id, version, currency, rate_per_run_minor, payment_terms)
values (pg_temp.id('941.program'), pg_temp.id('941.org'), 2, 'USD', 125000, 'at_completion');
select pg_temp.act_as(pg_temp.id('941.owner'));
select pg_temp.accept((select id from public.agreements where organization_id = pg_temp.id('941.org') and version = 2));
select results_eq($$ select rate_minor, terms_version from public.run_rate(pg_temp.id('941.run')) $$,
  $$ values (100000::bigint, 1) $$, 'QA-041: the produced run keeps its original rate');
reset role;

-- ===================== QA-040: deposit above the final earnings =====================
select pg_temp.act_as(pg_temp.id('df_approver'));
insert into t select 'pay942', public.approve_payment(pg_temp.id('942.assignment'), 'key-942-deposit');
reset role;
insert into t values ('proof942', pg_temp.doc(pg_temp.id('942.assignment'), pg_temp.id('pay942'), 'proof_of_transfer', pg_temp.id('df_finance')));
select pg_temp.act_as(pg_temp.id('df_finance'));
select throws_like($$ select public.release_payment(pg_temp.id('pay942'), pg_temp.id('proof942'), 'ref-941-1') $$,
  '%already on another payment%', 'a bank reference already used is refused');
select lives_ok($$ select public.release_payment(pg_temp.id('pay942'), pg_temp.id('proof942'), 'REF-941-1', true) $$,
  'unless marked as one transfer split across payments');
reset role;
select pg_temp.produce('942');
select pg_temp.verify('942');
select is(pg_temp.outstanding('942'), -20000::bigint, 'QA-040: 120,000 deposit, 100,000 earned: 20,000 overpaid');
select results_eq($$ select kind::text, amount_minor, status::text from public.reconciliation_items where assignment_id = pg_temp.id('942.assignment') $$,
  $$ values ('overpaid', 20000::bigint, 'open') $$, 'QA-040: a balance owed by the manufacturer is recorded');
select pg_temp.act_as(pg_temp.id('942.owner'));
select lives_ok($$ select public.confirm_payment(pg_temp.id('pay942'), 119000) $$, 'the owner confirms a different amount');
reset role;
select is((select amount_minor from public.reconciliation_items where payment_id = pg_temp.id('pay942') and kind = 'variance'), 1000::bigint,
  'a variance item is opened for the difference');

-- ===================== QA-017: paid data later invalidated =====================
select pg_temp.produce('943');
select pg_temp.verify('943');
select is(pg_temp.outstanding('943'), 100000::bigint, 'per-run terms: the verified run is payable');
select pg_temp.act_as(pg_temp.id('df_approver'));
insert into t select 'pay943', public.approve_payment(pg_temp.id('943.assignment'), 'key-943-run1');
reset role;
insert into t values ('proof943', pg_temp.doc(pg_temp.id('943.assignment'), pg_temp.id('pay943'), 'proof_of_transfer', pg_temp.id('df_finance')));
select pg_temp.act_as(pg_temp.id('df_finance'));
select public.release_payment(pg_temp.id('pay943'), pg_temp.id('proof943'), 'REF-943-1');
select lives_ok($$ select public.reverse_payment(pg_temp.id('pay943'), 'Transfer bounced') $$, 'finance records a bounced transfer');
reset role;
select results_eq($$ select status::text, bank_reference from public.payments where id = pg_temp.id('pay943') $$,
  $$ values ('approved', null::text) $$, 'a reversal returns the payment to Approved');
select pg_temp.act_as(pg_temp.id('df_finance'));
select lives_ok($$ select public.release_payment(pg_temp.id('pay943'), pg_temp.id('proof943'), 'REF-943-2') $$, 'and it is released again');
reset role;
-- The paid run's data turns out wrong: it goes back from Verified.
select pg_temp.act_as(pg_temp.id('943.operator'));
select public.correct_measurement((select m.id from public.measurements m join public.variables v on v.id = m.variable_id
                                    where m.run_id = pg_temp.id('943.run') and v.key = 'thickness'), '{"value": 140, "note": "Gauge recalibrated"}', 'Gauge was off');
reset role;
select is((select sum(amount_minor) from public.ledger_entries where run_id = pg_temp.id('943.run') and kind in ('earned', 'void')
            and idempotency_key not like 'void:payable:%'), 0::numeric, 'QA-017: its earning is voided, not deleted');
select results_eq($$ select kind::text, amount_minor, status::text from public.reconciliation_items where assignment_id = pg_temp.id('943.assignment') $$,
  $$ values ('overpaid', 100000::bigint, 'open') $$, 'QA-017: a reconciliation item records what was paid for it');
select pg_temp.act_as(pg_temp.id('df_approver'));
select throws_like($$ select public.resolve_reconciliation((select id from public.reconciliation_items where assignment_id = pg_temp.id('943.assignment')), 'repayment_requested', 'x') $$,
  '%only finance%', 'an approver can''t resolve it');
select pg_temp.act_as(pg_temp.id('df_finance'));
select lives_ok($$ select public.resolve_reconciliation((select id from public.reconciliation_items where assignment_id = pg_temp.id('943.assignment')), 'offset', 'Offset against the next run') $$,
  'finance decides: offset against future payments');
reset role;

-- ===================== Separation of duties =====================
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select public.review_run(pg_temp.id('943.run'), (select revision from public.runs where id = pg_temp.id('943.run')), 'verified', 'successful');
reset role;
-- The same person also holds the payment approver role.
insert into public.membership_roles (membership_id, role)
select id, 'payment_approver' from public.memberships where user_id = pg_temp.id('df_reviewer') and organization_id = pg_temp.id('df');
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select throws_like($$ select public.approve_payment(pg_temp.id('943.assignment'), 'key-943-sod') $$, '%you reviewed data%',
  'whoever reviewed a run''s data can''t approve its payment');
reset role;

-- ===================== QA-026, pro rata, QA-053 (synthetic) =====================
select pg_temp.produce('944');
select pg_temp.verify('944', 'aborted_for_safety');
select is((select amount_minor from public.simulation_ledger_entries where run_id = pg_temp.id('944.run') and kind = 'earned'), 100000::bigint,
  'QA-026: a verified safety abort earns the full rate (simulation ledger: synthetic)');
select pg_temp.produce('945');
update public.observations set status = 'verified', submitted_at = now(), received_at = now()
 where run_id = pg_temp.id('945.run') and day_offset = 0;
update public.observations set status = 'missed', status_reason = 'test'
 where run_id = pg_temp.id('945.run') and day_offset = 7;
select pg_temp.verify('945');
select results_eq($$ select r.quality_status::text, e.amount_minor from public.runs r
                      join public.simulation_ledger_entries e on e.run_id = r.id and e.kind = 'earned' where r.id = pg_temp.id('945.run') $$,
  $$ values ('incomplete', 50000::bigint) $$, 'an Incomplete run earns pro rata by verified check-ins (1 of 2)');
select pg_temp.act_as(pg_temp.id('df_approver'));
select throws_like($$ select public.approve_payment(pg_temp.id('944.assignment'), 'key-944-x') $$, '%don''t exist for synthetic%',
  'QA-053: still no payments for synthetic programs');
reset role;
select is((select count(*)::int from public.ledger_entries where program_id in (pg_temp.id('944.program'), pg_temp.id('945.program'))), 0,
  'QA-053: synthetic earnings never reach the real ledger');

-- ===================== Slack: money due =====================
select ok((select count(*) > 0 from public.notifications where channel = 'payments' and event = 'payment_due'
            and payload ? 'amount_minor' and not payload ? 'run'), 'money due is posted to the payments channel with the amount only');

select * from finish();
rollback;
