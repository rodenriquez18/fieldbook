-- Planned runs and run order (spec: Experiment designer, step 4: "Fieldbook generates the design
-- conditions (all combinations, or a subset the designer picks), plus a control condition, and
-- creates the planned runs with their target values. The designer sets replicates per condition
-- ... Run order can be randomised.")
--
-- Until now publishing never created runs (only the Program 000 seed had them). Conditions could
-- already be removed while the version is a draft (RLS), which is how a designer picks a subset.

alter table public.protocol_versions add column randomise_run_order boolean not null default false;

create or replace function public.publish_protocol_version(p_version uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.protocol_versions;
  v_type public.program_type;
  v_problem text;
  v_hash text;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers publish protocols' using errcode = 'insufficient_privilege';
  end if;
  select * into v from public.protocol_versions where id = p_version for update;
  if not found then
    raise exception 'protocol version not found' using errcode = 'no_data_found';
  end if;
  if v.status = 'published' then
    return v.published_at;
  end if;
  v_problem := private.design_errors(p_version);
  if v_problem is not null then
    raise exception 'design check failed: %', v_problem using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.design_warnings(p_version) w where not w.acknowledged) then
    raise exception 'acknowledge every design warning with a reason before publishing'
      using errcode = 'P0001', hint = 'QA-033';
  end if;
  select program_type into v_type from public.programs where id = v.program_id;
  if v_type = 'real' then
    v_hash := private.significant_sha256(p_version);
    if not exists (
      select 1 from public.expert_approvals ea
      join public.protocol_versions pv on pv.id = ea.protocol_version_id
      where pv.program_id = v.program_id and ea.significant_sha256 = v_hash
    ) then
      raise exception 'a real program needs expert approval of this design before publishing'
        using errcode = 'P0001', hint = 'QA-031';
    end if;
  end if;
  update public.protocol_versions set status = 'published', published_at = now() where id = p_version;
  update public.programs set status = 'active' where id = v.program_id and status = 'designing';
  -- The planned runs (spec: Experiment designer, step 4): replicates per condition, created when the
  -- program's first version is published. Numbered by condition, or in random order if the
  -- designer chose that. Later versions keep the existing runs; allocation to manufacturers
  -- follows separately.
  if not exists (select 1 from public.runs where program_id = v.program_id) then
    if (select coalesce(sum(replicates), 0) from public.design_conditions where protocol_version_id = p_version) > 999 then
      raise exception 'a program can have at most 999 runs' using errcode = 'check_violation';
    end if;
    insert into public.runs (program_id, protocol_version_id, design_condition_id, run_number)
    select v.program_id, p_version, c.id,
           row_number() over (order by case when v.randomise_run_order then random() end, c.is_control, c.code, g)
      from public.design_conditions c cross join generate_series(1, c.replicates) g
     where c.protocol_version_id = p_version;
  end if;
  return now();
end;

$$;

revoke all on function public.publish_protocol_version(uuid) from public, anon;
grant execute on function public.publish_protocol_version(uuid) to authenticated;
