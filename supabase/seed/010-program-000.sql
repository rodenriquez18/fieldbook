-- SYNTHETIC. Program 000 seed (source: docs/program-000.md). Illustrative demo data, not a
-- validated protocol. It writes only to the simulation ledger and never enters a commercial
-- release (QA-053). Idempotent: does nothing if program 000 already exists.
-- No real company, person or email: the manufacturer is "Synthetic Coatings Partner" (MFR-001).
-- Users are not seeded here; they are invited (demo) or created by the tests (e2e).

do $seed$
declare
  v_program uuid;
  v_protocol uuid;
  v_org uuid;
  v_qualification uuid;
  v_agreement uuid;
  v_assignment uuid;
  v_prediction public.model_predictions;
begin
  if exists (select 1 from public.programs where code = '000') then
    return;
  end if;

  insert into public.programs (code, name, program_type, status, expert_verification)
  values ('000', 'Coating durability under heat and humidity', 'synthetic', 'active', true)
  returning id into v_program;

  insert into public.program_confidential (program_id, research_question, hypothesis, target_capability, intended_use)
  values (v_program,
    'How cure temperature and humidity exposure affect the durability of a protective coating over 30 days',
    'High humidity exposure causes blistering within 30 days, worse at the lower cure temperature',
    'Predicting coating durability (synthetic demo)', 'Synthetic demo only: never sold');

  insert into public.protocol_versions (program_id, version, acceptance_criteria, safety_stop, photo_protocol)
  values (v_program, 1,
    'Successful: no blistering and adhesion of 4 or more at day 30. Failed: any blistering, or adhesion below 4 at day 30.',
    'Solvent odour or fumes beyond normal: stop and report an incident.',
    'The sample''s QR label and the grey/colour reference card in frame; plain background; fixed angle and distance; diffuse light, no flash glare.')
  returning id into v_protocol;

  insert into public.variables (protocol_version_id, key, name, role, data_type, unit, stage, target,
    tolerance, levels, choices, expected_min, expected_max, hard_min, hard_max, method, sort_order)
  values
    (v_protocol, 'cure_temperature', 'Cure temperature', 'independent', 'number', '°C', 'production',
      null, 2, '{25,60}', null, 15, 80, null, null, 'Oven thermometer', 10),
    (v_protocol, 'humidity_exposure', 'Humidity exposure', 'independent', 'number', '% RH', 'setup',
      null, 5, '{50,90}', null, 0, 100, 0, 100, 'Chamber hygrometer', 20),
    (v_protocol, 'coating_thickness', 'Coating thickness', 'controlled', 'number', 'µm', 'production',
      100, 10, null, null, 60, 160, 0, null, 'Dry film thickness gauge', 30),
    (v_protocol, 'substrate', 'Substrate', 'controlled', 'single_choice', null, 'setup',
      null, null, null, '{"Steel panel, 100 × 150 mm"}', null, null, null, null, '', 40),
    (v_protocol, 'blistering', 'Blistering', 'dependent', 'boolean', null, 'observation',
      null, null, null, null, null, null, null, null, 'Visual inspection', 50),
    (v_protocol, 'blistering_density', 'Blistering density', 'dependent', 'integer', 'rating 0-5', 'observation',
      null, null, null, null, 0, 5, 0, 5, 'Visual rating against the density chart', 60),
    (v_protocol, 'adhesion_rating', 'Adhesion rating', 'dependent', 'integer', 'rating 0-5', 'observation',
      null, null, null, null, 0, 5, 0, 5, 'Cross-cut tape test', 70),
    (v_protocol, 'gloss_change', 'Gloss change', 'dependent', 'number', '%', 'observation',
      null, null, null, null, -100, 100, null, null, 'Gloss meter, relative to day 0', 80),
    (v_protocol, 'photo', 'Photo against the reference card', 'dependent', 'photo', null, 'observation',
      null, null, null, null, null, null, null, null, 'In-app camera, photography protocol', 90);

  insert into public.design_conditions (protocol_version_id, code, label, is_control, targets, replicates)
  values
    (v_protocol, 'C1', '25 °C, 50 % RH', false, '{"cure_temperature": 25, "humidity_exposure": 50}', 2),
    (v_protocol, 'C2', '25 °C, 90 % RH', false, '{"cure_temperature": 25, "humidity_exposure": 90}', 2),
    (v_protocol, 'C3', '60 °C, 50 % RH', false, '{"cure_temperature": 60, "humidity_exposure": 50}', 2),
    (v_protocol, 'C4', '60 °C, 90 % RH', false, '{"cure_temperature": 60, "humidity_exposure": 90}', 2),
    (v_protocol, 'Control', 'Coated panel, sealed, room conditions (demo example)', true, '{}', 1);

  insert into public.sample_groups (protocol_version_id, name, samples_per_run, container, storage)
  values (v_protocol, 'Exposure panel', 1, 'Steel panel, 100 × 150 mm',
          'At the condition''s humidity, room temperature');

  insert into public.observation_templates (protocol_version_id, day_offset, window_days, late_limit_days,
    variable_keys, photo_required)
  values
    (v_protocol, 0, 1, 2, '{blistering,blistering_density,adhesion_rating,gloss_change}', true),
    (v_protocol, 7, 1, 2, '{blistering,blistering_density,gloss_change}', true),
    (v_protocol, 14, 1, 2, '{blistering,blistering_density,gloss_change}', true),
    (v_protocol, 30, 1, 2, '{blistering,blistering_density,adhesion_rating,gloss_change}', true);

  update public.protocol_versions set status = 'published', published_at = now() where id = v_protocol;

  -- The locked synthetic prediction (no real model was called).
  insert into public.model_predictions (program_id, protocol_version_id, provider, model_id, prompt,
    config, response, predictions, confidence, rubric_version)
  values (v_program, v_protocol, 'synthetic', 'synthetic-demo-model',
    'Will a 100 µm protective coating on steel show blistering by day 30 under each condition?',
    '{"note": "synthetic: no real model was called"}',
    'No blistering at day 30 under all conditions.',
    '{"C1": {"no_blistering_day_30": true}, "C2": {"no_blistering_day_30": true},
      "C3": {"no_blistering_day_30": true}, "C4": {"no_blistering_day_30": true},
      "Control": {"no_blistering_day_30": true}}',
    0.8, 'demo-1')
  returning * into v_prediction;
  update public.model_predictions
     set locked_at = now(), sha256 = private.prediction_sha256(v_prediction)
   where id = v_prediction.id;

  -- The synthetic manufacturer, qualified with every hard blocker satisfied and no overrides.
  select id into v_org from public.organizations where code = 'MFR-001';
  if v_org is null then
    insert into public.organizations (kind, code, name, time_zone)
    values ('manufacturer', 'MFR-001', 'Synthetic Coatings Partner', 'Asia/Manila')
    returning id into v_org;
  end if;
  insert into public.program_qualifications (program_id, organization_id)
  values (v_program, v_org) returning id into v_qualification;
  insert into public.qualification_items (qualification_id, label, kind, status)
  values
    (v_qualification, 'Safety: solvent handling and ventilation in place', 'hard_blocker', 'passed'),
    (v_qualification, 'Equipment: thickness gauge and humidity chamber available', 'hard_blocker', 'passed'),
    (v_qualification, 'Device and connectivity check passed', 'conditional', 'passed');
  update public.program_qualifications set status = 'passed', decided_at = now() where id = v_qualification;

  -- Synthetic agreement: at completion, USD 1,000.00 per run (simulation ledger only). Accepted in
  -- the app by the company owner.
  insert into public.agreements (program_id, organization_id, version, currency, rate_per_run_minor,
    payment_terms, permitted_uses, terms_text)
  values (v_program, v_org, 1, 'USD', 100000, 'at_completion', '{}',
    'SYNTHETIC DEMO AGREEMENT. Not a contract. No money is ever paid under it.')
  returning id into v_agreement;

  insert into public.assignments (program_id, organization_id, protocol_version_id, qualification_id,
    contract_value_minor)
  values (v_program, v_org, v_protocol, v_qualification, 900000)
  returning id into v_assignment;

  -- Planned runs: the full 2 × 2 design with 2 replicates plus a control. Only R001 (C2) is
  -- allocated to the manufacturer for the M3 slice.
  insert into public.runs (program_id, protocol_version_id, design_condition_id, assignment_id, run_number)
  select v_program, v_protocol, dc.id, case when x.n = 1 then v_assignment end, x.n
    from (values (1, 'C2'), (2, 'C1'), (3, 'C1'), (4, 'C2'), (5, 'C3'), (6, 'C3'),
                 (7, 'C4'), (8, 'C4'), (9, 'Control')) as x (n, code)
    join public.design_conditions dc on dc.protocol_version_id = v_protocol and dc.code = x.code;
end;
$seed$;
