-- M4 Experiment designer: field types, units, design generation, warnings (QA-033), expert
-- approval (QA-031), versioning (QA-004), guidelines, templates, expert access (QA-002).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '901', 'MFR-901');

-- A second designer, an expert partner and its expert.
insert into t values ('df_designer2', pg_temp.create_user('designer2@datafield.example.test'));
select pg_temp.add_member(pg_temp.id('df_designer2'), pg_temp.id('df'), '{program_designer}');
insert into t values ('xp', pg_temp.create_org('expert_partner', 'XP-001'));
insert into t values ('xp_expert', pg_temp.create_user('expert@xp-001.example.test'));
select pg_temp.add_member(pg_temp.id('xp_expert'), pg_temp.id('xp'), '{expert_reviewer}');
insert into t values ('mfr2', pg_temp.create_org('manufacturer', 'MFR-902'));

create function pg_temp.var(p_type public.variable_type, p_extra jsonb default '{}') returns public.variables
language sql as $$
  select jsonb_populate_record(null::public.variables, jsonb_build_object(
    'key', 'x', 'name', 'X', 'role', 'dependent', 'data_type', p_type, 'stage', 'observation',
    'alternative_units', '{}'::text[], 'config', '{}'::jsonb) || p_extra);
$$;

select plan(43);

-- ===================== Field types and units =====================
select is((select v_number from private.parse_value(pg_temp.var('number', '{"unit": "°C", "alternative_units": ["°F","K"]}'),
            '{"value": 212, "unit": "°F"}')), 100.0000000000, 'an alternative unit is converted (212 °F = 100 °C)');
select results_eq($$ select entered_value, entered_unit from private.parse_value(pg_temp.var('number', '{"unit": "°C", "alternative_units": ["°F"]}'),
            '{"value": 212, "unit": "°F"}') $$, $$ values (212::numeric, '°F') $$, 'the original entry is kept');
select is((select v_number from private.parse_value(pg_temp.var('number', '{"unit": "µm", "alternative_units": ["mil"]}'),
            '{"value": 4, "unit": "mil"}')), 101.6000000000, 'mil to µm');
select throws_like($$ select * from private.parse_value(pg_temp.var('number', '{"unit": "°C"}'), '{"value": 50, "unit": "°F"}') $$,
  '%can''t be entered in °F%', 'a unit that isn''t allowed is refused');
select is((select v_json from private.parse_value(pg_temp.var('multiple_choice', '{"choices": ["a","b","c"]}'), '{"value": ["c","a"]}')),
  '["a", "c"]'::jsonb, 'multiple choice keeps the chosen options');
select throws_like($$ select * from private.parse_value(pg_temp.var('multiple_choice', '{"choices": ["a"]}'), '{"value": ["z"]}') $$,
  '%one or more of the listed choices%', 'multiple choice refuses unlisted options');
select is((select v_text from private.parse_value(pg_temp.var('datetime'), '{"value": "2026-12-11T10:00:00+08:00"}')),
  '2026-12-11T02:00:00Z', 'date/time is stored in UTC');
select throws_like($$ select * from private.parse_value(pg_temp.var('datetime'), '{"value": "yesterday-ish"}') $$,
  '%must be a date and time%', 'a malformed date/time is refused');
select lives_ok($$ select * from private.parse_value(pg_temp.var('table', '{"config": {"columns": [{"key":"ingredient","label":"Ingredient","type":"text"},{"key":"pct","label":"%","type":"number"}], "total": {"column":"pct","equals":100}}}'),
                   '{"value": [{"ingredient":"Resin","pct":60},{"ingredient":"Solvent","pct":40}]}') $$,
  'a formulation table that totals 100 % is accepted');
select throws_like($$ select * from private.parse_value(pg_temp.var('table', '{"config": {"columns": [{"key":"ingredient","label":"Ingredient","type":"text"},{"key":"pct","label":"%","type":"number"}], "total": {"column":"pct","equals":100}}}'),
                      '{"value": [{"ingredient":"Resin","pct":60},{"ingredient":"Solvent","pct":30}]}') $$,
  '%must total 100%', 'a formulation that doesn''t total 100 % is refused');
select throws_like($$ select * from private.parse_value(pg_temp.var('table', '{"config": {"columns": [{"key":"ingredient","label":"Ingredient","type":"text"}]}}'),
                      '{"value": [{"ingredient":""}]}') $$, '%is required in every row%', 'required table cells are checked');
select ok(not private.field_applies(pg_temp.var('text', '{"config": {"show_if": {"key": "separated", "equals": true}}}'),
            '{"separated": {"value": false}}'), 'a conditional field does not apply when the other answer doesn''t match');
select ok(private.field_applies(pg_temp.var('text', '{"config": {"show_if": {"key": "separated", "equals": true}}}'),
            '{"separated": {"value": true}}'), 'and applies when it matches');
select throws_like($$ select * from private.parse_value(pg_temp.var('video'), '{"value": "x"}') $$,
  '%captured as evidence%', 'video is evidence, not a typed value');

-- ===================== Designing a program =====================
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select throws_like($$ select public.create_program('Nope', 'real') $$, '%only Datafield designers%', 'only designers create programs');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
insert into t select 'real', public.create_program('Synthetic test of a real-type program', 'real');
select is((select code from public.programs where id = pg_temp.id('real')), '902', 'the program gets the next free code');
insert into t select 'v1', id from public.protocol_versions where program_id = pg_temp.id('real');
select throws_like($$ insert into public.variables (protocol_version_id, key, name, role, data_type, unit, stage, alternative_units)
                      values (pg_temp.id('v1'), 'bad', 'Bad', 'observed', 'number', '°C', 'observation', '{kg}') $$,
  '%must measure the same quantity%', 'alternative units must measure the same quantity');
select throws_like($$ insert into public.variables (protocol_version_id, key, name, role, data_type, unit, stage)
                      values (pg_temp.id('v1'), 'bad', 'Bad', 'observed', 'number', 'furlongs', 'observation') $$,
  '%variables_unit_fk%', 'every unit comes from the catalogue');
insert into public.variables (protocol_version_id, key, name, role, data_type, unit, stage, levels, tolerance, sort_order)
values (pg_temp.id('v1'), 'temp', 'Temperature', 'independent', 'number', '°C', 'production', '{25,60}', 2, 1),
       (pg_temp.id('v1'), 'rh', 'Humidity', 'independent', 'number', '% RH', 'setup', '{50,90}', 5, 2);
insert into public.variables (protocol_version_id, key, name, role, data_type, stage, sort_order)
values (pg_temp.id('v1'), 'blisters', 'Blisters', 'dependent', 'boolean', 'observation', 3);
insert into public.sample_groups (protocol_version_id, name, samples_per_run) values (pg_temp.id('v1'), 'Panel', 1);
insert into public.observation_templates (protocol_version_id, day_offset, variable_keys) values (pg_temp.id('v1'), 0, '{blisters}');
select is(public.generate_design(pg_temp.id('v1'), true, 2), 5, 'full factorial 2 × 2 plus a control');
select is((select count(*)::int from public.design_conditions where protocol_version_id = pg_temp.id('v1') and targets ? 'temp' and targets ? 'rh'), 4,
  'each generated condition carries a target for every independent variable');

-- QA-033: two manufacturers, each condition at one site.
insert into public.design_allocations (protocol_version_id, design_condition_id, organization_id, runs)
select pg_temp.id('v1'), id, case when code in ('C1','C2') then pg_temp.id('901.org') else pg_temp.id('mfr2') end, 2
  from public.design_conditions where protocol_version_id = pg_temp.id('v1') and not is_control;
select ok(exists (select 1 from public.design_warnings(pg_temp.id('v1')) where kind = 'site_confounded'),
  'QA-033: a design where each condition runs at only one manufacturer warns of site confounding');
select ok(exists (select 1 from public.design_warnings(pg_temp.id('v1')) where kind = 'too_few_replicates'),
  'fewer than 3 replicates warns');
select throws_like($$ select public.publish_protocol_version(pg_temp.id('v1')) $$,
  '%acknowledge every design warning%', 'QA-033: publishing waits for every warning to be acknowledged');

-- QA-031: an expert can't approve before the warnings are acknowledged; then approval is needed.
reset role;
select pg_temp.act_as(pg_temp.id('df_expert'));
select throws_like($$ select public.approve_protocol_version(pg_temp.id('v1'), 'Full design') $$,
  '%expert profile%', 'an expert without a recorded profile can''t approve');
reset role;
insert into public.expert_profiles (user_id, qualifications, synthetic) values
  (pg_temp.id('df_expert'), 'Synthetic test expert: coatings chemistry', true),
  (pg_temp.id('xp_expert'), 'Synthetic partner expert', true),
  (pg_temp.id('df_designer'), 'Synthetic designer with expert profile', true);
select pg_temp.act_as(pg_temp.id('df_expert'));
select throws_like($$ select public.approve_protocol_version(pg_temp.id('v1'), 'Full design') $$,
  '%warning must be acknowledged%', 'approval waits for the warnings to be acknowledged');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select lives_ok($$ select public.acknowledge_design_warning(pg_temp.id('v1'), w.kind, w.detail, 'Pilot capacity; balanced in phase 2')
                     from public.design_warnings(pg_temp.id('v1')) w $$, 'the designer acknowledges each warning with a reason');
select is((select count(*)::int from public.design_warnings(pg_temp.id('v1')) where not acknowledged), 0, 'no warning is left open');
select throws_like($$ select public.publish_protocol_version(pg_temp.id('v1')) $$,
  '%needs expert approval%', 'QA-031: a real program can''t be published without expert approval');
reset role;
-- The designer has an expert profile too, but can't approve their own design.
update public.protocol_versions set created_by = pg_temp.id('df_designer') where id = pg_temp.id('v1');
select pg_temp.add_member(pg_temp.id('df_designer'), pg_temp.id('xp'), '{expert_reviewer}');
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ select public.approve_protocol_version(pg_temp.id('v1'), 'Own design') $$,
  '%can''t approve it%', 'the designer of a version can''t approve it');
reset role;

-- QA-002: an expert partner reads the objective; manufacturers never do.
select pg_temp.act_as(pg_temp.id('xp_expert'));
select is((select count(*)::int from public.program_confidential where program_id = pg_temp.id('real')), 1,
  'an expert reads the confidential objective of the design they review');
select isnt(public.approve_protocol_version(pg_temp.id('v1'), 'Variables, levels, schedule and acceptance', 'Few replicates'), null,
  'QA-031: the expert approves this exact version');
reset role;
select is((select acknowledged_warnings ->> 0 is not null from public.expert_approvals where protocol_version_id = pg_temp.id('v1')), true,
  'the approval records the acknowledged warnings the expert saw');
select pg_temp.act_as(pg_temp.id('901.operator'));
select is((select count(*)::int from public.program_confidential), 0, 'QA-002: a manufacturer still reads no confidential objective');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer2'));
select isnt(public.publish_protocol_version(pg_temp.id('v1')), null, 'with the approval, the real program is published');

-- ===================== Versioning (QA-004) =====================
insert into t select 'v2', public.create_protocol_version(pg_temp.id('real'));
select is((select count(*)::int from public.variables where protocol_version_id = pg_temp.id('v2')), 3, 'QA-004: a new draft version copies the design');
select is((select version from public.protocol_versions where id = pg_temp.id('v2')), 2, 'it is version 2');
update public.protocol_versions set photo_protocol = 'Card in frame' where id = pg_temp.id('v2');
select lives_ok($$ select public.publish_protocol_version(pg_temp.id('v2')) $$,
  'a version with no significant change keeps the earlier approval');
insert into t select 'v3', public.create_protocol_version(pg_temp.id('real'));
update public.variables set tolerance = 9 where protocol_version_id = pg_temp.id('v3') and key = 'temp';
select throws_like($$ select public.publish_protocol_version(pg_temp.id('v3')) $$,
  '%needs expert approval%', 'a significant change (a tolerance) needs re-approval');
select is((select status::text from public.protocol_versions where id = pg_temp.id('v1')), 'published', 'QA-004: version 1 stays as it was');

-- ===================== Guidelines and templates =====================
insert into t select 'tpl', public.save_program_template(pg_temp.id('v1'), 'Coating template');
insert into t select 'from_tpl', public.create_program('From template', 'synthetic', pg_temp.id('tpl'));
select is((select count(*)::int from public.variables v join public.protocol_versions pv on pv.id = v.protocol_version_id
            where pv.program_id = pg_temp.id('from_tpl')), 3, 'a program created from a template starts with its design');
reset role;
set local session_replication_role = replica;
insert into public.guidelines (protocol_version_id, kind, body) values (pg_temp.id('901.protocol'), 'safety', 'Stop if fumes.');
set local session_replication_role = origin;
select pg_temp.act_as(pg_temp.id('901.owner'));
select public.accept_agreement(pg_temp.id('901.agreement'));
select public.commit_run(pg_temp.id('901.run'));
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(), '{"temp": {"value": 26}, "thickness": {"value": 104}}') $$,
  '%acknowledge the guidelines%', 'operators acknowledge the guidelines before their first task');
select isnt(public.acknowledge_guidelines(pg_temp.id('901.protocol')), null, 'the operator acknowledges them');
select lives_ok($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(), '{"temp": {"value": 26}, "thickness": {"value": 104}}') $$,
  'then production can be logged');
reset role;

select * from finish();
rollback;
