'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { toDays } from './schedule';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import type { ActionResult } from '@/lib/work/actions';

/**
 * Server actions for the experiment designer (M4). Each takes a FormData from a designer form,
 * validates it, and writes as the signed-in user: RLS lets only Datafield designers write program
 * tables, the lock triggers refuse changes to published versions (QA-004), and the database
 * functions enforce warnings (QA-033) and expert approval (QA-031).
 */

type Err = { message: string; hint?: string | null };
const fail = (e: Err): { ok: false; message: string } => ({ ok: false, message: e.message });
const invalid = (issues?: z.ZodError): { ok: false; message: string } => ({
  ok: false,
  message: issues?.issues[0]?.message ?? 'Some values are not valid.',
});

async function db() {
  await requireActiveUser();
  return createClient();
}
// The generated client types know every table and function; these helpers keep the forms simple.
type Loose = {
  from: (t: string) => {
    insert: (v: unknown) => {
      select: (c: string) => {
        single: () => Promise<{ data: { id: string } | null; error: Err | null }>;
      };
    };
    update: (v: unknown) => { eq: (c: string, v: string) => Promise<{ error: Err | null }> };
    delete: () => { eq: (c: string, v: string) => Promise<{ error: Err | null }> };
    upsert: (v: unknown, o?: unknown) => Promise<{ error: Err | null }>;
  };
  rpc: (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: Err | null }>;
};
const loose = async () => (await db()) as unknown as Loose;

const text = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const num = (fd: FormData, k: string): number | null => {
  const v = text(fd, k).replace(',', '.');
  if (v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : Number.NaN;
};
const list = (fd: FormData, k: string) =>
  text(fd, k)
    .split(/\n|,/)
    .map((s) => s.trim())
    .filter(Boolean);
const uuid = z.string().uuid();

function refresh(programId?: string) {
  revalidatePath(programId ? `/programs/${programId}/design` : '/programs');
}

export async function createProgram(fd: FormData): Promise<ActionResult<string>> {
  const parsed = z
    .object({
      name: z.string().min(1, 'Name the program.').max(200),
      type: z.enum(['draft', 'synthetic', 'internal_test', 'real']),
      template: z.union([uuid, z.literal('')]),
    })
    .safeParse({ name: text(fd, 'name'), type: text(fd, 'type'), template: text(fd, 'template') });
  if (!parsed.success) return invalid(parsed.error);
  const { data, error } = await (
    await loose()
  ).rpc('create_program', {
    p_name: parsed.data.name,
    p_type: parsed.data.type,
    p_template: parsed.data.template || null,
  });
  if (error) return fail(error);
  refresh();
  return { ok: true, data: data as string };
}

export async function saveObjective(fd: FormData): Promise<ActionResult> {
  const programId = text(fd, 'programId');
  if (!uuid.safeParse(programId).success) return invalid();
  const { error } = await (
    await loose()
  )
    .from('program_confidential')
    .update({
      research_question: text(fd, 'research_question'),
      hypothesis: text(fd, 'hypothesis'),
      target_capability: text(fd, 'target_capability'),
      intended_use: text(fd, 'intended_use'),
    })
    .eq('program_id', programId);
  if (error) return fail(error);
  refresh(programId);
  return { ok: true, data: undefined };
}

export async function savePrediction(fd: FormData): Promise<ActionResult> {
  const programId = text(fd, 'programId');
  const versionId = text(fd, 'versionId');
  let predictions: unknown;
  let config: unknown;
  try {
    predictions = JSON.parse(text(fd, 'predictions') || '{}');
    config = JSON.parse(text(fd, 'config') || '{}');
  } catch {
    return { ok: false, message: 'Predictions and configuration must be valid JSON objects.' };
  }
  const parsed = z
    .object({
      provider: z.string().min(1, 'Provider is required.'),
      model_id: z.string().min(1, 'The exact model identifier is required.'),
      prompt: z.string().min(1, 'The exact prompt is required.'),
      predictions: z.record(z.string(), z.unknown()),
      config: z.record(z.string(), z.unknown()),
      confidence: z.number().min(0).max(1).nullable(),
      rubric_version: z.string().min(1, 'The rubric version is required.'),
    })
    .safeParse({
      provider: text(fd, 'provider'),
      model_id: text(fd, 'model_id'),
      prompt: text(fd, 'prompt'),
      predictions,
      config,
      confidence: num(fd, 'confidence'),
      rubric_version: text(fd, 'rubric_version'),
    });
  if (!parsed.success || !uuid.safeParse(programId).success || !uuid.safeParse(versionId).success)
    return invalid(parsed.error);
  const { error } = await (
    await loose()
  )
    .from('model_predictions')
    .insert({
      ...parsed.data,
      program_id: programId,
      protocol_version_id: versionId,
      system_instructions: text(fd, 'system_instructions'),
      context: text(fd, 'context'),
      tools: text(fd, 'tools'),
      response: text(fd, 'response'),
      predicted_at: text(fd, 'predicted_at')
        ? new Date(text(fd, 'predicted_at')).toISOString()
        : new Date().toISOString(),
    })
    .select('id')
    .single();
  if (error) return fail(error);
  refresh(programId);
  return { ok: true, data: undefined };
}

export async function lockPrediction(fd: FormData): Promise<ActionResult> {
  const { error } = await (
    await loose()
  ).rpc('lock_model_prediction', { p_prediction: text(fd, 'id') });
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}

const KEY = /^[a-z][a-z0-9_]{0,39}$/;

/** Add or edit a variable of a draft version (all field types; spec: designer step 3). */
export async function saveVariable(fd: FormData): Promise<ActionResult> {
  const programId = text(fd, 'programId');
  const id = text(fd, 'id');
  const type = text(fd, 'data_type');
  const numberLike = type === 'number' || type === 'integer';
  const config: Record<string, unknown> = {};
  if (text(fd, 'help')) config.help = text(fd, 'help');
  if (text(fd, 'example')) config.example = text(fd, 'example');
  if (fd.get('optional') === 'on') config.required = false;
  if (text(fd, 'show_if_key')) {
    const raw = text(fd, 'show_if_equals');
    config.show_if = {
      key: text(fd, 'show_if_key'),
      equals:
        raw === 'true'
          ? true
          : raw === 'false'
            ? false
            : Number.isFinite(Number(raw)) && raw !== ''
              ? Number(raw)
              : raw,
    };
  }
  if (type === 'table') {
    // One column per line: key | label | number or text | optional
    config.columns = list(fd, 'columns').map((line) => {
      const [key = '', label = '', kind = 'text', opt = ''] = line.split('|').map((s) => s.trim());
      return {
        key,
        label: label || key,
        type: kind === 'number' ? 'number' : 'text',
        required: opt !== 'optional',
      };
    });
    if (text(fd, 'total_column'))
      config.total = {
        column: text(fd, 'total_column'),
        equals: num(fd, 'total_equals') ?? 100,
        tolerance: num(fd, 'total_tolerance') ?? 0,
      };
  }
  const row = {
    key: text(fd, 'key'),
    name: text(fd, 'name'),
    role: text(fd, 'role'),
    data_type: type,
    unit: numberLike ? text(fd, 'unit') || null : null,
    alternative_units: numberLike ? fd.getAll('alternative_units').map(String) : [],
    stage: text(fd, 'stage'),
    target: numberLike ? num(fd, 'target') : null,
    tolerance: numberLike ? num(fd, 'tolerance') : null,
    levels:
      numberLike && text(fd, 'role') === 'independent' ? list(fd, 'levels').map(Number) : null,
    choices:
      type === 'single_choice' || type === 'multiple_choice'
        ? text(fd, 'choices')
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
        : null,
    expected_min: numberLike ? num(fd, 'expected_min') : null,
    expected_max: numberLike ? num(fd, 'expected_max') : null,
    hard_min: numberLike ? num(fd, 'hard_min') : null,
    hard_max: numberLike ? num(fd, 'hard_max') : null,
    method: text(fd, 'method'),
    sort_order: num(fd, 'sort_order') ?? 0,
    config,
  };
  const parsed = z
    .object({
      key: z.string().regex(KEY, 'Key: lowercase letters, digits and _ (start with a letter).'),
      name: z.string().min(1, 'Name the variable.'),
      role: z.enum(['independent', 'controlled', 'dependent', 'observed', 'judgment']),
      data_type: z.enum([
        'number',
        'integer',
        'boolean',
        'single_choice',
        'multiple_choice',
        'text',
        'datetime',
        'table',
        'photo',
        'video',
        'instrument_file',
      ]),
      stage: z.enum(['setup', 'production', 'observation']),
    })
    .safeParse(row);
  if (!parsed.success) return invalid(parsed.error);
  for (const v of [
    row.target,
    row.tolerance,
    row.expected_min,
    row.expected_max,
    row.hard_min,
    row.hard_max,
    ...(row.levels ?? []),
  ])
    if (typeof v === 'number' && Number.isNaN(v))
      return { ok: false, message: 'Numbers must be numbers, for example 25 or 0.5.' };
  if (numberLike && !row.unit) return { ok: false, message: 'Choose a unit for a number field.' };
  const c = await loose();
  if (id) {
    const { error } = await c.from('variables').update(row).eq('id', id);
    if (error) return fail(error);
  } else {
    const { error } = await c
      .from('variables')
      .insert({ ...row, protocol_version_id: text(fd, 'versionId') })
      .select('id')
      .single();
    if (error) return fail(error);
  }
  refresh(programId);
  return { ok: true, data: undefined };
}

async function deleteFrom(table: string, fd: FormData): Promise<ActionResult> {
  const { error } = await (await loose()).from(table).delete().eq('id', text(fd, 'id'));
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}
export async function deleteVariable(fd: FormData) {
  return deleteFrom('variables', fd);
}
export async function deleteSampleGroup(fd: FormData) {
  return deleteFrom('sample_groups', fd);
}
export async function deleteObservationTemplate(fd: FormData) {
  return deleteFrom('observation_templates', fd);
}
export async function deleteGuideline(fd: FormData) {
  return deleteFrom('guidelines', fd);
}
/** Drop a condition from a draft design (the designer's subset of combinations). */
export async function deleteCondition(fd: FormData) {
  return deleteFrom('design_conditions', fd);
}

/** Fieldbook's suggestion: every condition at every chosen site, spread evenly (QA-033). */
export async function balanceAllocation(fd: FormData): Promise<ActionResult> {
  const { error } = await (
    await loose()
  ).rpc('balance_allocation', { p_version: text(fd, 'versionId') });
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}

/** Run order: by condition (default) or randomised when the runs are created at publishing. */
export async function setRunOrder(fd: FormData): Promise<ActionResult> {
  const { error } = await (
    await loose()
  )
    .from('protocol_versions')
    .update({ randomise_run_order: fd.get('randomise') === 'on' })
    .eq('id', text(fd, 'versionId'));
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}

export async function generateDesign(fd: FormData): Promise<ActionResult> {
  const replicates = num(fd, 'replicates') ?? 3;
  const { error } = await (
    await loose()
  ).rpc('generate_design', {
    p_version: text(fd, 'versionId'),
    p_include_control: fd.get('control') === 'on',
    p_replicates: replicates,
  });
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}

export async function saveCondition(fd: FormData): Promise<ActionResult> {
  const replicates = num(fd, 'replicates');
  if (replicates === null || !Number.isInteger(replicates) || replicates < 1)
    return { ok: false, message: 'Replicates: a whole number of at least 1.' };
  const update: Record<string, unknown> = { replicates };
  if (text(fd, 'label')) update.label = text(fd, 'label');
  const { error } = await (
    await loose()
  )
    .from('design_conditions')
    .update(update)
    .eq('id', text(fd, 'id'));
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}

/** Runs of one condition at one manufacturer; 0 removes the allocation. */
export async function saveAllocation(fd: FormData): Promise<ActionResult> {
  const runs = num(fd, 'runs') ?? 0;
  if (!Number.isInteger(runs) || runs < 0) return { ok: false, message: 'Runs: a whole number.' };
  const c = await loose();
  const conditionId = text(fd, 'conditionId');
  const orgId = text(fd, 'organizationId');
  const supabase = await db();
  const del = await supabase
    .from('design_allocations')
    .delete()
    .eq('design_condition_id', conditionId)
    .eq('organization_id', orgId);
  if (del.error) return fail(del.error);
  if (runs > 0) {
    const { error } = await c
      .from('design_allocations')
      .insert({
        protocol_version_id: text(fd, 'versionId'),
        design_condition_id: conditionId,
        organization_id: orgId,
        runs,
      })
      .select('id')
      .single();
    if (error) return fail(error);
  }
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}

export async function saveSampleGroup(fd: FormData): Promise<ActionResult> {
  const n = num(fd, 'samples_per_run');
  if (!text(fd, 'name') || n === null || !Number.isInteger(n) || n < 1)
    return { ok: false, message: 'Name the group and give a whole number of samples per run.' };
  const { error } = await (
    await loose()
  )
    .from('sample_groups')
    .insert({
      protocol_version_id: text(fd, 'versionId'),
      name: text(fd, 'name'),
      samples_per_run: n,
      container: text(fd, 'container'),
      storage: text(fd, 'storage'),
    })
    .select('id')
    .single();
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}

export async function saveObservationTemplate(fd: FormData): Promise<ActionResult> {
  const when = num(fd, 'day_offset');
  const unit = z.enum(['days', 'weeks', 'months']).catch('days').parse(text(fd, 'offset_unit'));
  if (when === null || !Number.isInteger(when) || when < 0)
    return { ok: false, message: 'When: a whole number, 0 or more.' };
  const day = toDays(when, unit);
  if (day > 3660) return { ok: false, message: 'When: at most 10 years after production.' };
  // Empty: every sample kind, as before; otherwise one kind's own check-in (ADR 0009).
  const kind = text(fd, 'sample_group_id');
  if (kind && !uuid.safeParse(kind).success) return invalid();
  const { error } = await (
    await loose()
  )
    .from('observation_templates')
    .insert({
      protocol_version_id: text(fd, 'versionId'),
      day_offset: day,
      sample_group_id: kind || null,
      window_days: num(fd, 'window_days') ?? 1,
      late_limit_days: num(fd, 'late_limit_days') ?? 2,
      variable_keys: fd.getAll('variable_keys').map(String),
      photo_required: fd.get('photo_required') === 'on',
      video_required: fd.get('video_required') === 'on',
      // The sample's label must be readable in the photo (only with a photo).
      label_in_photo: fd.get('photo_required') === 'on' && fd.get('label_in_photo') === 'on',
      optional: fd.get('optional') === 'on',
    })
    .select('id')
    .single();
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}

export async function saveProtocolText(fd: FormData): Promise<ActionResult> {
  const { error } = await (
    await loose()
  )
    .from('protocol_versions')
    .update({
      acceptance_criteria: text(fd, 'acceptance_criteria'),
      safety_stop: text(fd, 'safety_stop'),
      photo_protocol: text(fd, 'photo_protocol'),
    })
    .eq('id', text(fd, 'versionId'));
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}

export async function saveGuideline(fd: FormData): Promise<ActionResult> {
  if (!text(fd, 'body')) return { ok: false, message: 'Write the guideline.' };
  const { error } = await (
    await loose()
  )
    .from('guidelines')
    .insert({
      protocol_version_id: text(fd, 'versionId'),
      kind: text(fd, 'kind'),
      body: text(fd, 'body'),
      sort_order: num(fd, 'sort_order') ?? 0,
    })
    .select('id')
    .single();
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}

export async function acknowledgeWarning(fd: FormData): Promise<ActionResult> {
  if (!text(fd, 'reason'))
    return { ok: false, message: 'Give a reason for accepting this warning.' };
  const { error } = await (
    await loose()
  ).rpc('acknowledge_design_warning', {
    p_version: text(fd, 'versionId'),
    p_kind: text(fd, 'kind'),
    p_detail: text(fd, 'detail'),
    p_reason: text(fd, 'reason'),
  });
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}

export async function publishVersion(fd: FormData): Promise<ActionResult> {
  const { error } = await (
    await loose()
  ).rpc('publish_protocol_version', { p_version: text(fd, 'versionId') });
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}

export async function newVersion(fd: FormData): Promise<ActionResult> {
  const { error } = await (
    await loose()
  ).rpc('create_protocol_version', { p_program: text(fd, 'programId') });
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}

export async function saveAsTemplate(fd: FormData): Promise<ActionResult> {
  if (!text(fd, 'name')) return { ok: false, message: 'Name the template.' };
  const { error } = await (
    await loose()
  ).rpc('save_program_template', { p_version: text(fd, 'versionId'), p_name: text(fd, 'name') });
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}

export async function approveVersion(fd: FormData): Promise<ActionResult> {
  if (!text(fd, 'scope')) return { ok: false, message: 'Say what you approved.' };
  const { error } = await (
    await loose()
  ).rpc('approve_protocol_version', {
    p_version: text(fd, 'versionId'),
    p_scope: text(fd, 'scope'),
    p_limitations: text(fd, 'limitations'),
  });
  if (error) return fail(error);
  revalidatePath('/approvals');
  return { ok: true, data: undefined };
}

export async function saveExpertProfile(fd: FormData): Promise<ActionResult> {
  if (!text(fd, 'qualifications')) return { ok: false, message: 'Record the qualifications.' };
  const userId = uuid.safeParse(text(fd, 'userId'));
  if (!userId.success) return { ok: false, message: 'Choose an expert.' };
  const years = text(fd, 'years_experience');
  if (years !== '' && !/^\d{1,2}$/.test(years))
    return { ok: false, message: 'Years of experience is a whole number from 0 to 80.' };
  const { error } = await (
    await loose()
  ).rpc('save_expert_profile', {
    p_user: userId.data,
    p: {
      qualifications: text(fd, 'qualifications'),
      fields: text(fd, 'fields'),
      degree_or_role: text(fd, 'degree_or_role'),
      years_experience: years,
      conflicts: text(fd, 'conflicts'),
      conflict_organizations: list(fd, 'conflict_organizations').map((c) => c.toUpperCase()),
      program_types: fd.getAll('program_types').map(String),
      synthetic: fd.get('synthetic') === 'on',
    },
  });
  if (error) return fail(error);
  revalidatePath('/experts');
  return { ok: true, data: undefined };
}

export async function acknowledgeGuidelines(fd: FormData): Promise<ActionResult> {
  const { error } = await (
    await loose()
  ).rpc('acknowledge_guidelines', { p_version: text(fd, 'versionId') });
  if (error) return fail(error);
  revalidatePath('/', 'layout');
  return { ok: true, data: undefined };
}

// ---------------------------------------------------------------------------
// Guideline files (spec: Guidelines): PDF attachments and good / bad example photos.
// ---------------------------------------------------------------------------
export async function startGuidelineFile(input: {
  versionId: string;
  kind: string;
  caption: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
}): Promise<ActionResult<{ id: string; signedUrl: string }>> {
  const parsed = z
    .object({
      versionId: uuid,
      kind: z.enum(['attachment', 'good_example', 'bad_example']),
      caption: z.string().max(300),
      fileName: z.string().min(1).max(200),
      mimeType: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
      byteSize: z.number().int().min(1).max(20_971_520),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
    })
    .safeParse(input);
  if (!parsed.success)
    return { ok: false, message: 'Choose a PDF, JPEG or PNG file of up to 20 MB.' };
  const p = parsed.data;
  if ((p.kind === 'attachment') !== (p.mimeType === 'application/pdf'))
    return {
      ok: false,
      message: 'Attachments are PDFs; good and bad examples are JPEG or PNG photos.',
    };
  const { data, error } = await (
    await loose()
  ).rpc('register_guideline_file', {
    p_version: p.versionId,
    p_kind: p.kind,
    p_caption: p.caption,
    p_file_name: p.fileName,
    p_mime_type: p.mimeType,
    p_byte_size: p.byteSize,
    p_sha256: p.sha256,
  });
  if (error) return fail(error);
  const reg = data as { id: string; path: string };
  const { createAdminClient } = await import('@/lib/supabase/admin');
  const signed = await createAdminClient()
    .storage.from('guideline-files')
    .createSignedUploadUrl(reg.path);
  if (signed.error) return { ok: false, message: 'The upload could not be prepared. Try again.' };
  return { ok: true, data: { id: reg.id, signedUrl: signed.data.signedUrl } };
}

export async function confirmGuidelineFile(id: string, programId: string): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return { ok: false, message: 'Some values are not valid.' };
  const { error } = await (await loose()).rpc('confirm_guideline_file', { p_file: id });
  if (error) return fail(error);
  refresh(programId);
  return { ok: true, data: undefined };
}

export async function removeGuidelineFile(fd: FormData): Promise<ActionResult> {
  const { error } = await (await loose()).rpc('remove_guideline_file', { p_file: text(fd, 'id') });
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}

/** Photo location (spec: Evidence capture): off by default; collected only with consent. */
export async function setLocationRequirement(fd: FormData): Promise<ActionResult> {
  const programId = text(fd, 'programId');
  if (!uuid.safeParse(programId).success)
    return { ok: false, message: 'Some values are not valid.' };
  const { error } = await (
    await loose()
  ).rpc('set_location_requirement', {
    p_program: programId,
    p_required: fd.get('required') === 'true',
  });
  if (error) return fail(error);
  revalidatePath(`/programs/${programId}`);
  return { ok: true, data: undefined };
}

/** The supervisor step (Rod: option A): operators' work waits for the company's supervisor. */
export async function setSupervisorReview(fd: FormData): Promise<ActionResult> {
  const programId = text(fd, 'programId');
  if (!uuid.safeParse(programId).success)
    return { ok: false, message: 'Some values are not valid.' };
  const { error } = await (
    await loose()
  ).rpc('set_supervisor_review', {
    p_program: programId,
    p_on: fd.get('on') === 'true',
  });
  if (error) return fail(error);
  revalidatePath(`/programs/${programId}`);
  return { ok: true, data: undefined };
}

/**
 * The equipment check before the first batch (ADR 0009): production waits until the company has
 * scanned its machines and the sensor kit, calibrated and reading, with the phone's clock right.
 */
export async function setEquipmentCheckRequired(fd: FormData): Promise<ActionResult> {
  const programId = text(fd, 'programId');
  if (!uuid.safeParse(programId).success)
    return { ok: false, message: 'Some values are not valid.' };
  const { error } = await (
    await loose()
  ).rpc('set_equipment_check_required', {
    p_program: programId,
    p_on: fd.get('on') === 'true',
  });
  if (error) return fail(error);
  revalidatePath(`/programs/${programId}`);
  return { ok: true, data: undefined };
}

/** Batch sheet: one ingredient of the recipe, with its amount per batch (decision 0006). */
export async function saveIngredient(fd: FormData): Promise<ActionResult> {
  const quantity = num(fd, 'quantity');
  const tolerance = num(fd, 'tolerance_pct');
  if (!/^[a-z][a-z0-9_]{0,39}$/.test(text(fd, 'key')))
    return { ok: false, message: 'Key: lowercase letters, digits and _ , starting with a letter.' };
  if (!text(fd, 'name') || !text(fd, 'unit'))
    return { ok: false, message: 'Name the ingredient and its unit.' };
  if (quantity === null || Number.isNaN(quantity) || quantity <= 0)
    return { ok: false, message: 'Amount per batch: a number above 0.' };
  if (tolerance !== null && (Number.isNaN(tolerance) || tolerance < 0 || tolerance > 100))
    return { ok: false, message: 'Tolerance: a percentage from 0 to 100, or empty.' };
  const { error } = await (
    await loose()
  )
    .from('formula_ingredients')
    .insert({
      protocol_version_id: text(fd, 'versionId'),
      key: text(fd, 'key'),
      name: text(fd, 'name'),
      unit: text(fd, 'unit'),
      quantity,
      tolerance_pct: tolerance,
      specification: text(fd, 'specification'),
      sort_order: num(fd, 'sort_order') ?? 0,
      // Every lot charged must have its supplier certificate on file (ADR 0009).
      coa_required: fd.get('coa_required') === 'on',
    })
    .select('id')
    .single();
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}
export async function deleteIngredient(fd: FormData) {
  return deleteFrom('formula_ingredients', fd);
}

/** One condition's own amount of an ingredient; empty goes back to the recipe's amount. */
export async function setConditionFormula(fd: FormData): Promise<ActionResult> {
  const quantity = num(fd, 'quantity');
  if (quantity !== null && (Number.isNaN(quantity) || quantity <= 0))
    return { ok: false, message: 'Amount: a number above 0, or empty for the recipe amount.' };
  const { error } = await (
    await loose()
  ).rpc('set_condition_formula', {
    p_condition: text(fd, 'conditionId'),
    p_ingredient_key: text(fd, 'ingredientKey'),
    p_quantity: quantity,
  });
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}

/**
 * Batch sheet: a numbered processing instruction, optionally on Tenkara-approved equipment. A step
 * can be timed (the operator taps start and finish), have a planned duration, and record production
 * fields at the moment it happens, judgment calls among them (ADR 0009).
 */
export async function saveProcessStep(fd: FormData): Promise<ActionResult> {
  const n = num(fd, 'step_number');
  if (n === null || !Number.isInteger(n) || n < 1 || n > 99)
    return { ok: false, message: 'Step: a whole number from 1 to 99.' };
  if (!text(fd, 'instruction')) return { ok: false, message: 'Write the instruction.' };
  if (text(fd, 'title').length > 120)
    return { ok: false, message: 'Title: 120 characters at most.' };
  const equipment = text(fd, 'approved_equipment_id');
  if (equipment && !uuid.safeParse(equipment).success) return invalid();
  const seconds = num(fd, 'planned_seconds');
  if (seconds !== null && (!Number.isInteger(seconds) || seconds < 1 || seconds > 86400))
    return { ok: false, message: 'Planned time: whole seconds from 1 to 86,400, or empty.' };
  const keys = fd
    .getAll('variable_keys')
    .map((k) => String(k))
    .filter((k) => /^[a-z][a-z0-9_]{0,39}$/.test(k));
  const { error } = await (
    await loose()
  )
    .from('process_steps')
    .insert({
      protocol_version_id: text(fd, 'versionId'),
      step_number: n,
      instruction: text(fd, 'instruction'),
      approved_equipment_id: equipment || null,
      title: text(fd, 'title'),
      timed: fd.get('timed') === 'on',
      planned_seconds: seconds,
      variable_keys: keys,
      // Only sites whose register holds this approved model can run the program (ADR 0009).
      equipment_required: Boolean(equipment) && fd.get('equipment_required') === 'on',
      photo_required: fd.get('photo_required') === 'on',
      video_required: fd.get('video_required') === 'on',
    })
    .select('id')
    .single();
  if (error) return fail(error);
  refresh(text(fd, 'programId'));
  return { ok: true, data: undefined };
}
export async function deleteProcessStep(fd: FormData) {
  return deleteFrom('process_steps', fd);
}
