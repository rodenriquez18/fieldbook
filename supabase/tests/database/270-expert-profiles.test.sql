-- Expert profile details (spec "Expert reviewers"): field, degree or role, years of experience,
-- conflicts of interest and the program types the expert may approve. Real-program verification
-- and sign-offs are recorded against the profile; conflicts and program types are enforced.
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
select pg_temp.slice_fixture('synthetic', '901', 'MFR-901');
select pg_temp.slice_fixture('real', '903', 'MFR-903', 'per_verified_run');

-- Bring both runs through data review to "waiting for the expert".
create function pg_temp.ready(p text) returns void
language plpgsql as $$
declare
  v_photo uuid;
begin
  perform pg_temp.act_as(pg_temp.id(p || '.owner'));
  perform pg_temp.accept(pg_temp.id(p || '.agreement'));
  perform public.commit_run(pg_temp.id(p || '.run'));
  reset role;
  perform pg_temp.act_as(pg_temp.id(p || '.operator'));
  perform public.log_production(pg_temp.id(p || '.run'), gen_random_uuid(), now(),
    '{"temp": {"value": 26}, "thickness": {"value": 104}}');
  perform public.scan_sample('FB-' || p || '-R001-S01', 'camera');
  select evidence_id into v_photo from public.register_evidence(gen_random_uuid(), pg_temp.id(p || '.run'),
    (select id from public.samples where code = 'FB-' || p || '-R001-S01'),
    (select id from public.observations where run_id = pg_temp.id(p || '.run') and day_offset = 0),
    'photo', 'image/jpeg', 2000000, md5(p) || md5(p), 2000, 1500, 'in_app',
    '{"brightness": 120, "dark_share": 0, "bright_share": 0, "long_edge": 2000}', null, now(), gen_random_uuid(), 'test');
  reset role;
  perform pg_temp.fake_upload(v_photo);
  perform pg_temp.act_as(pg_temp.id(p || '.operator'));
  perform public.confirm_evidence(v_photo);
  perform public.submit_observation((select id from public.observations where run_id = pg_temp.id(p || '.run') and day_offset = 0),
    gen_random_uuid(), 'camera', '{"blistering": {"value": true}, "rating": {"value": 2}}');
  perform public.propose_outcome(pg_temp.id(p || '.run'), 'failed');
  reset role;
  perform pg_temp.act_as(pg_temp.id('df_reviewer'));
  perform public.review_run(pg_temp.id(p || '.run'), (select revision from public.runs where id = pg_temp.id(p || '.run')),
    'verified', 'failed', '');
  reset role;
end $$;
select pg_temp.ready('901');
select pg_temp.ready('903');

create function pg_temp.verify(p text) returns uuid
language sql as $$
  select public.expert_verify_run(pg_temp.id(p || '.run'), (select revision from public.runs where id = pg_temp.id(p || '.run')),
    'verified', 'failed');
$$;

select plan(14);

-- ===================== No profile =====================
select pg_temp.act_as(pg_temp.id('df_expert'));
select throws_like($$ select pg_temp.verify('903') $$, '%expert profile%',
  'a real program''s run is verified only against a recorded expert profile');
reset role;

-- ===================== Who records the profile =====================
select pg_temp.act_as(pg_temp.id('df_expert'));
select throws_like($$ select public.save_expert_profile(pg_temp.id('df_expert'), '{"qualifications": "Self-declared"}') $$,
  '%only a Datafield admin%', 'an expert can''t write their own profile');
reset role;
select pg_temp.act_as(pg_temp.id('df_admin'));
select throws_like($$ select public.save_expert_profile(pg_temp.id('df_expert'),
                        '{"qualifications": "Chemist", "conflict_organizations": ["NOPE-1"]}') $$,
  '%company code%', 'a conflict must name an existing company');
select throws_like($$ select public.save_expert_profile(pg_temp.id('df_expert'),
                        '{"qualifications": "Chemist", "program_types": ["draft"]}') $$,
  '%program_types%', 'draft programs need no approval, so they are not an approvable type');
select throws_like($$ select public.save_expert_profile(pg_temp.id('df_expert'),
                        '{"qualifications": "Chemist", "years_experience": "81"}') $$,
  '%years_experience%', 'years of experience stay within a plausible range');
select lives_ok($$ select public.save_expert_profile(pg_temp.id('df_expert'),
                     '{"qualifications": "Synthetic test expert", "fields": "Coatings", "degree_or_role": "PhD, polymer chemistry",
                       "years_experience": "12", "conflicts": "Consulted for MFR-903 in 2025",
                       "conflict_organizations": ["MFR-903"], "program_types": ["synthetic"], "synthetic": true}') $$,
  'the admin records field, degree or role, years, conflicts and program types');
reset role;
select results_eq($$ select degree_or_role, years_experience, program_types::text[], cardinality(conflict_organizations)
                      from public.expert_profiles where user_id = pg_temp.id('df_expert') $$,
  $$ values ('PhD, polymer chemistry', 12, array['synthetic'], 1) $$, 'the profile details are stored');

-- ===================== Program types and conflicts are enforced =====================
select pg_temp.act_as(pg_temp.id('df_expert'));
select throws_like($$ select pg_temp.verify('903') $$, '%doesn''t cover real%',
  'an expert whose profile doesn''t cover real programs can''t verify a real run');
select lives_ok($$ select pg_temp.verify('901') $$, 'the same expert verifies a synthetic run their profile covers');
reset role;
select pg_temp.act_as(pg_temp.id('df_admin'));
select lives_ok($$ select public.save_expert_profile(pg_temp.id('df_expert'),
                     '{"qualifications": "Synthetic test expert", "conflict_organizations": ["MFR-903"],
                       "program_types": ["synthetic", "real"]}') $$, 'the admin widens the program types');
reset role;
select pg_temp.act_as(pg_temp.id('df_expert'));
select throws_like($$ select pg_temp.verify('903') $$, '%conflict of interest%',
  'a declared conflict with the manufacturer blocks verification of its run');
reset role;
select pg_temp.act_as(pg_temp.id('df_admin'));
select lives_ok($$ select public.save_expert_profile(pg_temp.id('df_expert'),
                     '{"qualifications": "Synthetic test expert", "program_types": ["synthetic", "real"]}') $$,
  'the admin clears the conflict');
reset role;
select pg_temp.act_as(pg_temp.id('df_expert'));
select lives_ok($$ select pg_temp.verify('903') $$, 'with no conflict and real programs covered, the expert verifies');
reset role;

-- ===================== Direct writes =====================
select pg_temp.act_as(pg_temp.id('df_expert'));
update public.expert_profiles set conflict_organizations = '{}', program_types = '{synthetic,internal_test,real}'
 where user_id = auth.uid();
reset role;
select is((select program_types::text[] from public.expert_profiles where user_id = pg_temp.id('df_expert')),
  array['synthetic', 'real'], 'an expert can''t widen their own profile directly');

select * from finish();
rollback;
