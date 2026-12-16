-- Equipment limits checked against run targets (decision 0006: "manuals and constraints (e.g. max
-- batch size, temperature range) checked against targets").
--
-- A run's machines are the company's equipment linked to the Tenkara-approved equipment its process
-- steps name. Each machine's limits are compared with the run's targets for its condition:
-- * a limit whose parameter is a numeric field of the design (its key or name, any case) and whose
--   unit matches (or is blank) is compared with that field's target;
-- * a "batch size" limit is compared with the recipe's total for the condition, when every
--   ingredient is in the limit's unit.
-- These are warnings for the manufacturer and Tenkara, never blocks: the people on the floor know
-- their machines, and a limit may be stated differently from the design.
create function public.run_equipment_warnings(p_run uuid)
returns table (equipment_id uuid, equipment_name text, parameter text, unit text,
               min_value numeric, max_value numeric, target numeric)
language sql
stable
security definer
set search_path = ''
as $$
  with r as (
    select x.* from public.runs x
     where x.id = p_run and x.assignment_id is not null and private.can_read_run(x.id)
  ),
  machines as (
    select distinct e.id, e.name
      from r
      join public.assignments a on a.id = r.assignment_id
      join public.process_steps s on s.protocol_version_id = r.protocol_version_id
                                 and s.approved_equipment_id is not null
      join public.equipment e on e.approved_equipment_id = s.approved_equipment_id
                             and e.organization_id = a.organization_id and e.retired_at is null
  ),
  targets as (
    select lower(v.key) as key, lower(v.name) as name, coalesce(v.unit, '') as unit,
           coalesce(case when jsonb_typeof(dc.targets -> v.key) = 'number' then (dc.targets ->> v.key)::numeric end,
                    v.target) as target
      from r
      join public.variables v on v.protocol_version_id = r.protocol_version_id
                             and v.data_type in ('number', 'integer') and v.stage <> 'observation'
      join public.design_conditions dc on dc.id = r.design_condition_id
    union all
    -- The recipe's total for the condition, as "batch size", when every ingredient shares one unit.
    select 'batch size', 'batch size', min(i.unit),
           sum(private.formula_quantity(r.design_condition_id, i))
      from r join public.formula_ingredients i on i.protocol_version_id = r.protocol_version_id
     group by r.design_condition_id
    having count(distinct i.unit) = 1
  )
  select m.id, m.name, c.parameter, c.unit, c.min_value, c.max_value, t.target
    from machines m
    join public.equipment_constraints c on c.equipment_id = m.id
    join targets t on lower(btrim(c.parameter)) in (t.key, t.name)
                  and (btrim(c.unit) = '' or c.unit = t.unit)
   where t.target is not null
     and ((c.min_value is not null and t.target < c.min_value)
       or (c.max_value is not null and t.target > c.max_value))
   order by m.name, c.parameter;
$$;

revoke all on function public.run_equipment_warnings(uuid) from public, anon, authenticated;
grant execute on function public.run_equipment_warnings(uuid) to authenticated;
