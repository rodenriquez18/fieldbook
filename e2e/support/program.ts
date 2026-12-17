import { randomBytes } from 'node:crypto';
import { admin } from './auth';

/**
 * A fresh copy of the seeded synthetic Program 000 for one test: same protocol, conditions,
 * schedule and locked prediction, a new three-digit code, a new qualified synthetic manufacturer
 * with an (unaccepted) agreement and assignment, and run R001 (condition C2) allocated to it.
 * Tests can then run the slice in parallel and repeatedly. SYNTHETIC data only.
 */
export interface SliceProgram {
  programId: string;
  code: string;
  orgId: string;
  orgCode: string;
  agreementId: string;
  assignmentId: string;
  runId: string;
}

type Row = Record<string, unknown>;

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

/** A batch sheet recipe for the copy (decision 0006), added before it is published. */
export interface Recipe {
  ingredients: {
    key: string;
    name: string;
    unit: string;
    quantity: number;
    tolerance_pct?: number;
  }[];
  steps?: string[];
  /** Approved equipment the first step runs on. */
  stepEquipmentId?: string;
  /** Own amounts per condition code, e.g. { C2: { resin: 12 } }. */
  formula?: Record<string, Record<string, number>>;
}

export async function copyProgram000(
  options: {
    real?: boolean;
    invoiceRequired?: boolean;
    recipe?: Recipe;
    milestonePct?: number;
    /** Observation days that require a video. */
    videoDays?: number[];
    /** Observation days whose photo must show the sample's QR label. */
    labelDays?: number[];
    /** Extra fields for the copy, e.g. judgment calls (ADR 0009). */
    extraVariables?: Row[];
    /** Steps with timing and the fields recorded at them (ADR 0009). */
    runSteps?: {
      instruction: string;
      title?: string;
      timed?: boolean;
      planned_seconds?: number;
      variable_keys?: string[];
      approved_equipment_id?: string;
      equipment_required?: boolean;
      photo_required?: boolean;
      video_required?: boolean;
    }[];
  } = {},
): Promise<SliceProgram> {
  const db = admin();
  const source = must(
    await db.from('programs').select('id').eq('code', '000').single(),
    'program 000',
  );
  const protocol = must(
    await db
      .from('protocol_versions')
      .select('*')
      .eq('program_id', source.id)
      .eq('status', 'published')
      .single(),
    'protocol',
  );
  const [variables, conditions, groups, templates, prediction] = await Promise.all([
    db.from('variables').select('*').eq('protocol_version_id', protocol.id),
    db.from('design_conditions').select('*').eq('protocol_version_id', protocol.id),
    db.from('sample_groups').select('*').eq('protocol_version_id', protocol.id),
    db.from('observation_templates').select('*').eq('protocol_version_id', protocol.id),
    db.from('model_predictions').select('*').eq('program_id', source.id).single(),
  ]);
  const strip = (rows: Row[] | null, versionId: string) =>
    (rows ?? []).map(({ id: _id, protocol_version_id: _p, ...rest }) => ({
      ...rest,
      protocol_version_id: versionId,
    }));

  let program: { id: string; code: string } | null = null;
  for (let attempt = 0; attempt < 20 && !program; attempt++) {
    const code = String(100 + (randomBytes(2).readUInt16BE() % 900));
    const r = await db
      .from('programs')
      .insert({
        code,
        name: 'Coating durability under heat and humidity (e2e copy)',
        // A "real" copy is still test data; it exists to exercise real-money rules (M11).
        program_type: options.real ? 'real' : 'synthetic',
        status: 'active',
      })
      .select('id, code')
      .single();
    if (!r.error) program = r.data;
  }
  if (!program) throw new Error('no free program code');

  const version = must(
    await db
      .from('protocol_versions')
      .insert({
        program_id: program.id,
        version: 1,
        acceptance_criteria: protocol.acceptance_criteria,
        safety_stop: protocol.safety_stop,
        photo_protocol: protocol.photo_protocol,
      })
      .select('id')
      .single(),
    'protocol copy',
  );
  must(
    await db.from('variables').insert(strip(variables.data, version.id)).select('id'),
    'variables',
  );
  must(
    await db.from('design_conditions').insert(strip(conditions.data, version.id)).select('id'),
    'conditions',
  );
  must(
    await db.from('sample_groups').insert(strip(groups.data, version.id)).select('id'),
    'groups',
  );
  must(
    await db.from('observation_templates').insert(strip(templates.data, version.id)).select('id'),
    'templates',
  );
  if (options.extraVariables?.length)
    must(
      await db
        .from('variables')
        .insert(options.extraVariables.map((v) => ({ ...v, protocol_version_id: version.id })))
        .select('id'),
      'extra variables',
    );
  if (options.runSteps?.length)
    must(
      await db
        .from('process_steps')
        .insert(
          options.runSteps.map((st, n) => ({
            protocol_version_id: version.id,
            step_number: n + 1,
            instruction: st.instruction,
            title: st.title ?? '',
            timed: st.timed ?? false,
            planned_seconds: st.planned_seconds ?? null,
            variable_keys: st.variable_keys ?? [],
            approved_equipment_id: st.approved_equipment_id ?? null,
            equipment_required: st.equipment_required ?? false,
            photo_required: st.photo_required ?? false,
            video_required: st.video_required ?? false,
          })),
        )
        .select('id'),
      'run steps',
    );
  if (options.videoDays?.length)
    must(
      await db
        .from('observation_templates')
        .update({ video_required: true })
        .eq('protocol_version_id', version.id)
        .in('day_offset', options.videoDays)
        .select('id'),
      'video days',
    );
  if (options.labelDays?.length)
    must(
      await db
        .from('observation_templates')
        .update({ label_in_photo: true })
        .eq('protocol_version_id', version.id)
        .in('day_offset', options.labelDays)
        .select('id'),
      'label days',
    );
  if (options.recipe) {
    const r = options.recipe;
    must(
      await db
        .from('formula_ingredients')
        .insert(
          r.ingredients.map((i, n) => ({
            ...i,
            tolerance_pct: i.tolerance_pct ?? null,
            protocol_version_id: version.id,
            sort_order: n,
          })),
        )
        .select('id'),
      'ingredients',
    );
    if (r.steps?.length)
      must(
        await db
          .from('process_steps')
          .insert(
            r.steps.map((instruction, n) => ({
              protocol_version_id: version.id,
              step_number: n + 1,
              instruction,
              approved_equipment_id: n === 0 ? (r.stepEquipmentId ?? null) : null,
            })),
          )
          .select('id'),
        'steps',
      );
    for (const [code, formula] of Object.entries(r.formula ?? {}))
      must(
        await db
          .from('design_conditions')
          .update({ formula })
          .eq('protocol_version_id', version.id)
          .eq('code', code)
          .select('id'),
        'formula',
      );
  }
  must(
    await db
      .from('protocol_versions')
      .update({ status: 'published', published_at: new Date().toISOString() })
      .eq('id', version.id)
      .select('id'),
    'publish',
  );
  const p = must(prediction, 'prediction') as Row;
  must(
    await db
      .from('model_predictions')
      .insert({
        program_id: program.id,
        protocol_version_id: version.id,
        provider: p.provider,
        model_id: p.model_id,
        prompt: p.prompt,
        config: p.config,
        response: p.response,
        predictions: p.predictions,
        confidence: p.confidence,
        rubric_version: p.rubric_version,
        // Locked: the hash is a stand-in for the copy; the seed's own prediction carries the real one.
        locked_at: new Date().toISOString(),
        sha256: randomBytes(32).toString('hex'),
      })
      .select('id'),
    'prediction',
  );

  const orgCode = `MFR-${randomBytes(3).toString('hex').toUpperCase()}`;
  const org = must(
    await db
      .from('organizations')
      .insert({
        kind: 'manufacturer',
        code: orgCode,
        name: `Synthetic ${orgCode}`,
        time_zone: 'Asia/Manila',
      })
      .select('id')
      .single(),
    'org',
  );
  const q = must(
    await db
      .from('program_qualifications')
      .insert({ program_id: program.id, organization_id: org.id })
      .select('id')
      .single(),
    'qualification',
  );
  must(
    await db
      .from('qualification_items')
      .insert({
        qualification_id: q.id,
        label: 'Safety in place',
        kind: 'hard_blocker',
        status: 'passed',
      })
      .select('id'),
    'item',
  );
  must(
    await db
      .from('program_qualifications')
      .update({ status: 'passed', decided_at: new Date().toISOString() })
      .eq('id', q.id)
      .select('id'),
    'pass',
  );
  const agreement = must(
    await db
      .from('agreements')
      .insert({
        program_id: program.id,
        organization_id: org.id,
        version: 1,
        currency: 'USD',
        rate_per_run_minor: 100000,
        payment_terms: options.milestonePct ? 'milestones' : 'at_completion',
        production_milestone_pct: options.milestonePct ?? null,
        invoice_required: options.invoiceRequired ?? false,
        terms_text: options.real
          ? 'E2E TEST AGREEMENT (test data only). Not a contract.'
          : 'SYNTHETIC DEMO AGREEMENT. Not a contract.',
      })
      .select('id')
      .single(),
    'agreement',
  );
  const assignment = must(
    await db
      .from('assignments')
      .insert({
        program_id: program.id,
        organization_id: org.id,
        protocol_version_id: version.id,
        qualification_id: q.id,
        contract_value_minor: 900000,
      })
      .select('id')
      .single(),
    'assignment',
  );
  const c2 = must(
    await db
      .from('design_conditions')
      .select('id')
      .eq('protocol_version_id', version.id)
      .eq('code', 'C2')
      .single(),
    'C2',
  );
  const run = must(
    await db
      .from('runs')
      .insert({
        program_id: program.id,
        protocol_version_id: version.id,
        design_condition_id: c2.id,
        assignment_id: assignment.id,
        run_number: 1,
      })
      .select('id')
      .single(),
    'run',
  );
  return {
    programId: program.id,
    code: program.code,
    orgId: org.id,
    orgCode,
    agreementId: agreement.id,
    assignmentId: assignment.id,
    runId: run.id,
  };
}

/** A user in an existing organisation with the given roles. */
export async function memberOf(
  orgId: string,
  orgCode: string,
  roles: string[],
): Promise<{ email: string; userId: string }> {
  const db = admin();
  const email = `e2e-${randomBytes(3).toString('hex')}@${orgCode.toLowerCase()}.example.test`;
  const created = await db.auth.admin.createUser({ email, email_confirm: true });
  if (created.error) throw created.error;
  const m = must(
    await db
      .from('memberships')
      .insert({ organization_id: orgId, user_id: created.data.user.id })
      .select('id')
      .single(),
    'membership',
  );
  must(
    await db
      .from('membership_roles')
      .insert(roles.map((role) => ({ membership_id: m.id, role })))
      .select('role'),
    'roles',
  );
  return { email, userId: created.data.user.id };
}
