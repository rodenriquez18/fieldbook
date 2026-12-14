-- Regression: a new program's code was "highest code + 1" padded to three digits. Once a program
-- held 999 (an e2e copy of Program 000 picks a random three-digit code), the next code was 1000,
-- which lpad cut to "100": a duplicate, so no program could be created. Codes stay three digits
-- (Program 000, 001, ...): the next one after the highest, or else the lowest unused one; when all
-- 999 are taken, the designer is told so.
create or replace function public.create_program(p_name text, p_type public.program_type, p_template uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_version uuid;
  v_code text;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers create programs' using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_name, ''))) = 0 then
    raise exception 'name the program' using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtext('fieldbook.program_code'));
  select lpad(n::text, 3, '0') into v_code
    from (select coalesce(max(code::int), 0) + 1 n from public.programs where code ~ '^[0-9]{3}$') nxt
   where n <= 999;
  if v_code is null then
    select lpad(n::text, 3, '0') into v_code
      from generate_series(1, 999) n
     where not exists (select 1 from public.programs p where p.code = lpad(n::text, 3, '0'))
     order by n limit 1;
  end if;
  if v_code is null then
    raise exception 'all 999 program codes are in use' using errcode = 'P0001';
  end if;
  insert into public.programs (code, name, program_type) values (v_code, btrim(p_name), p_type)
  returning id into v_id;
  insert into public.program_confidential (program_id) values (v_id);
  insert into public.protocol_versions (program_id, version) values (v_id, 1) returning id into v_version;
  if p_template is not null then
    perform private.apply_snapshot(v_version, (select snapshot from public.program_templates where id = p_template));
  end if;
  return v_id;
end;
$$;
