-- Buyer download links (spec Dataset Studio, "Delivery"): time-limited, logged, revocable links
-- for released real datasets; buyers never log in. Only a hash of the token is stored; synthetic
-- data is never delivered; a recalled release stops its links.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
do $$
declare
  v uuid := pg_temp.create_user('df-admin@datafield.example.test');
begin
  perform pg_temp.add_member(v, pg_temp.id('df'), '{admin}');
  insert into t values ('df_admin', v);
end $$;
select pg_temp.slice_fixture('real', '903', 'MFR-903', 'per_verified_run');
select pg_temp.slice_fixture('synthetic', '901', 'MFR-901');

-- Releases in the states the tests need (the build and publish path is tested in 180).
do $$
declare
  r record;
  v uuid;
begin
  for r in select * from (values ('rel', '903', 'commercial', 'released'), ('draft', '903', 'commercial', 'built'),
                                 ('syn', '901', 'synthetic_demo', 'released')) x (name, prog, kind, status) loop
    insert into public.dataset_releases (program_id, version, release_kind, status, generator_version, rules_version,
        manifest, manifest_sha256, storage_prefix, built_at, released_at)
      values (pg_temp.id(r.prog || '.program'), case r.name when 'draft' then '1.1' else '1.0' end,
        r.kind::public.release_kind, r.status::public.release_status, 'fieldbook-release/2', 'rules-1',
        '{"files": [{"path": "data/outcomes.csv"}]}', repeat('a', 64), gen_random_uuid()::text, now(),
        case when r.status = 'released' then now() end)
    returning id into v;
    insert into t values (r.name, v);
  end loop;
end $$;

select plan(15);

-- ===================== Creating =====================
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ select public.create_release_download_link(pg_temp.id('rel'), 'Lab A', 7, repeat('c', 64)) $$,
  '%only a Datafield admin%', 'a designer can''t create a buyer link');
reset role;
select pg_temp.act_as(pg_temp.id('df_admin'));
select throws_like($$ select public.create_release_download_link(pg_temp.id('draft'), 'Lab A', 7, repeat('c', 64)) $$,
  '%only a released dataset%', 'an unreleased dataset can''t be delivered');
select throws_like($$ select public.create_release_download_link(pg_temp.id('syn'), 'Lab A', 7, repeat('c', 64)) $$,
  '%never delivered%', 'synthetic data is never delivered to buyers');
select throws_like($$ select public.create_release_download_link(pg_temp.id('rel'), 'Lab A', 31, repeat('c', 64)) $$,
  '%1 to 30 days%', 'a link lasts at most 30 days');
select lives_ok($$ insert into t values ('link', public.create_release_download_link(pg_temp.id('rel'), 'Lab A', 7, repeat('c', 64))) $$,
  'an admin creates a 7-day link for a released real dataset');
select is((select token_sha256 from public.release_download_links where id = pg_temp.id('link')), repeat('c', 64),
  'only the token''s hash is stored');
reset role;

-- ===================== Resolving and logging =====================
select pg_temp.act_as_anon();
select throws_like($$ select * from public.resolve_release_download(repeat('c', 64)) $$, '%permission denied%',
  'an anonymous caller can''t resolve a link in the database');
reset role;
set local role service_role;
select is((select release_id from public.resolve_release_download(repeat('c', 64))), pg_temp.id('rel'),
  'the server resolves a valid token to its release');
select is((select count(*)::int from public.resolve_release_download(repeat('d', 64))), 0, 'an unknown token resolves to nothing');
select lives_ok($$ select public.record_release_download(pg_temp.id('link'), 'data/outcomes.csv') $$, 'each download is logged');
reset role;
select pg_temp.act_as(pg_temp.id('df_admin'));
select is((select count(*)::int from public.release_downloads where link_id = pg_temp.id('link')), 1,
  'staff see the download log');
reset role;

-- ===================== Expiry, recall and revocation =====================
update public.dataset_releases set status = 'recalled' where id = pg_temp.id('rel');
set local role service_role;
select is((select count(*)::int from public.resolve_release_download(repeat('c', 64))), 0, 'a recalled release stops its links');
reset role;
update public.dataset_releases set status = 'released' where id = pg_temp.id('rel');
select pg_temp.act_as(pg_temp.id('df_admin'));
select lives_ok($$ select public.revoke_release_download_link(pg_temp.id('link')) $$, 'an admin revokes the link');
select throws_like($$ select public.revoke_release_download_link(pg_temp.id('link')) $$, '%already revoked%',
  'a link is revoked once');
reset role;
set local role service_role;
select is((select count(*)::int from public.resolve_release_download(repeat('c', 64))), 0, 'a revoked link resolves to nothing');
reset role;

select * from finish();
rollback;
