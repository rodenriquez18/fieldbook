-- Company documents with expiry (decision 0006): managers keep registrations and certificates on
-- file; status shows expired, expiring within 30 days, or valid; renewals supersede by title.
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

create function pg_temp.doc(p_name text, p jsonb) returns uuid
language plpgsql as $$
declare
  v uuid := (public.register_company_document(pg_temp.id('901.org'), p, p_name || '.pdf', 'application/pdf', 1000,
    md5(p_name) || md5(p_name)) ->> 'id')::uuid;
begin
  insert into t values (p_name, v);
  return v;
end $$;

select plan(9);

select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select pg_temp.doc('x', '{"kind": "permit", "title": "Permit"}') $$,
  '%only the company owner or a supervisor%', 'an operator can''t add company documents');
reset role;
select pg_temp.act_as(pg_temp.id('901.owner'));
select throws_like($$ select pg_temp.doc('bad', '{"kind": "permit", "title": "Permit", "issued_on": "2026-06-01", "expires_on": "2026-01-01"}') $$,
  '%company_documents_check%', 'an expiry before the issue date is refused');
select pg_temp.doc('reg_old', jsonb_build_object('kind', 'registration', 'title', 'State registration',
  'expires_on', (current_date - 10)::text));
select pg_temp.doc('cert', jsonb_build_object('kind', 'certificate', 'title', 'ISO 9001',
  'expires_on', (current_date + 20)::text));
select pg_temp.doc('ins', jsonb_build_object('kind', 'insurance', 'title', 'Liability insurance',
  'expires_on', (current_date + 200)::text));
reset role;
insert into storage.objects (bucket_id, name, metadata)
select 'company-documents', storage_path, jsonb_build_object('size', byte_size) from public.company_documents;
select pg_temp.act_as(pg_temp.id('901.owner'));
select public.confirm_company_document(id) from t where name in ('reg_old', 'cert', 'ins');
select results_eq($$ select status from public.company_document_status(pg_temp.id('901.org')) s
                      join t on t.id = s.document_id order by t.name $$,
  $$ values ('expiring'), ('valid'), ('expired') $$, 'expired, expiring within 30 days and valid are told apart');

-- The renewal supersedes the expired registration.
select pg_temp.doc('reg_new', jsonb_build_object('kind', 'registration', 'title', 'State registration',
  'expires_on', (current_date + 365)::text));
reset role;
insert into storage.objects (bucket_id, name, metadata)
select 'company-documents', storage_path, jsonb_build_object('size', byte_size) from public.company_documents
 where id = pg_temp.id('reg_new');
select pg_temp.act_as(pg_temp.id('901.owner'));
select public.confirm_company_document(pg_temp.id('reg_new'));
select is((select superseded from public.company_document_status(pg_temp.id('901.org')) where document_id = pg_temp.id('reg_old')),
  true, 'the renewal supersedes the expired registration');
select is((select status from public.company_document_status(pg_temp.id('901.org')) where document_id = pg_temp.id('reg_new')),
  'valid', 'the renewal is valid');
reset role;

select throws_like($$ update public.company_documents set title = 'x' where id = pg_temp.id('cert') $$,
  '%never changed%', 'documents are never edited');
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select is((select count(*)::int from public.company_documents where organization_id = pg_temp.id('901.org')), 4,
  'Tenkara staff read the company''s documents');
reset role;
select pg_temp.act_as(pg_temp.id('902.owner'));
select is((select count(*)::int from public.company_documents), 0, 'another company sees none');
select is((select count(*)::int from public.company_document_status(pg_temp.id('901.org'))), 0,
  'nor their status');
reset role;

select * from finish();
rollback;
