-- Redactions at the data rights review: the reviewer (an admin) removes a field or ingredient, or
-- replaces it with codes, on a built release before any sign-off, with a reason; the release is
-- rebuilt. Redactions are never changed, are visible to Tenkara staff only, and can't be added
-- after a sign-off or on a generator version 1 release.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('real', '953', 'MFR-953');
insert into t values ('df_admin', pg_temp.create_user('df-admin@datafield.example.test'));
select pg_temp.add_member(pg_temp.id('df_admin'), pg_temp.id('df'), '{admin}');
-- Test only: add an ingredient to the published version.
alter table public.formula_ingredients disable trigger formula_ingredients_locked;
insert into public.formula_ingredients (protocol_version_id, key, name, unit, quantity)
values (pg_temp.id('953.protocol'), 'secret_additive', 'Secret additive', 'kg', 1);
alter table public.formula_ingredients enable trigger formula_ingredients_locked;

create function pg_temp.release(p_version text, p_generator text) returns uuid
language sql as $$
  insert into public.dataset_releases (program_id, version, release_kind, status, generator_version, rules_version,
    manifest, manifest_sha256)
  values (pg_temp.id('953.program'), p_version, 'commercial', 'built', p_generator, 'anonymise/v1',
    '{"files": []}', repeat('a', 64))
  returning id
$$;
insert into t values ('r2', pg_temp.release('1.0', 'fieldbook-release/2'));
insert into t values ('r1', pg_temp.release('0.9', 'fieldbook-release/1'));
insert into t values ('signed', pg_temp.release('1.1', 'fieldbook-release/2'));
insert into public.release_signoffs (release_id, kind, signed_by, note)
values (pg_temp.id('signed'), 'scientific', pg_temp.id('df_expert'), 'Fine');

select plan(14);

select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ select public.redact_release_field(pg_temp.id('r2'), 'variable', 'thickness', 'code', 'x') $$,
  '%data rights reviewer%', 'only the data rights reviewer (an admin) redacts');
select ok((select count(*) from public.release_redactable(pg_temp.id('r2'))) >= 3,
  'Tenkara staff see the fields and ingredients that can be redacted');
reset role;

select pg_temp.act_as(pg_temp.id('df_admin'));
select throws_like($$ select public.redact_release_field(pg_temp.id('r2'), 'variable', 'not_a_field', 'remove', 'x') $$,
  '%no variable "not_a_field"%', 'only a field of this program');
select throws_like($$ select public.redact_release_field(pg_temp.id('r2'), 'variable', 'thickness', 'code', '  ') $$,
  '%reason%', 'a redaction needs a reason');
select lives_ok($$ select public.redact_release_field(pg_temp.id('r2'), 'variable', 'thickness', 'code',
                    'Exact film build is the manufacturer''s know-how') $$,
  'the reviewer replaces a field with codes');
reset role;
select is((select status::text from public.dataset_releases where id = pg_temp.id('r2')), 'building',
  'the release is rebuilt with it');
select is((select count(*)::int from public.jobs where type = 'release.build' and payload ->> 'release_id' = pg_temp.id('r2')::text), 1,
  'a build is queued');

update public.dataset_releases set status = 'built' where id = pg_temp.id('r2');
select pg_temp.act_as(pg_temp.id('df_admin'));
select throws_like($$ select public.redact_release_field(pg_temp.id('r2'), 'variable', 'thickness', 'remove', 'again') $$,
  '%already redacted%', 'a field is redacted once per release');
select lives_ok($$ select public.redact_release_field(pg_temp.id('r2'), 'ingredient', 'secret_additive', 'remove', 'Trade secret') $$,
  'an ingredient can be removed');
select throws_like($$ select public.redact_release_field(pg_temp.id('signed'), 'variable', 'thickness', 'remove', 'late') $$,
  '%before the sign-offs%', 'no redactions after a sign-off');
select throws_like($$ select public.redact_release_field(pg_temp.id('r1'), 'variable', 'thickness', 'remove', 'old') $$,
  '%fieldbook-release/2%', 'generator version 1 releases are not redacted (they are kept reproducible)');
reset role;

select throws_like($$ update public.release_redactions set reason = 'changed' $$, '%append-only%',
  'a redaction is never changed');

select pg_temp.act_as(pg_temp.id('953.owner'));
select is((select count(*)::int from public.release_redactions), 0, 'manufacturers can''t see redactions');
select is((select count(*)::int from public.release_redactable(pg_temp.id('r2'))), 0,
  'or what can be redacted');
reset role;

select * from finish();
rollback;
