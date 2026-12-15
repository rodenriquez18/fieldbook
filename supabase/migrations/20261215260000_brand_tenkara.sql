-- Rename: the company is shown as "Tenkara" instead of "Datafield" (Rod, Dec 15, 2026, decision 0006).
-- Only what people read changes: messages raised by database functions, the staff organisation's
-- display name, the placeholder for the contracting entity, and a new version of the agreement
-- template. Internal identifiers stay (organisation kind 'datafield', code DATAFIELD, role and
-- function names), and agreements already generated or accepted are never touched: their text is
-- frozen with its checksum.

-- Every function whose body mentions the old name is recreated with the new one. CREATE OR REPLACE
-- keeps each function's owner and grants.
do $$
declare
  r record;
  v_def text;
begin
  for r in
    select p.oid
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private')
       and p.prokind = 'f'
       and p.prosrc like '%Datafield%'
  loop
    v_def := replace(pg_get_functiondef(r.oid), 'Datafield', 'Tenkara');
    execute v_def;
  end loop;
end
$$;

update public.organizations set name = replace(name, 'Datafield', 'Tenkara') where kind = 'datafield';

alter table public.agreements alter column datafield_entity set default 'Tenkara entity (to be confirmed)';

-- The template is append-only: version 2 carries the new name; version 1 stays for agreements made from it.
insert into public.agreement_templates (name, version, body)
select t.name, t.version + 1, replace(t.body, 'Datafield', 'Tenkara')
  from public.agreement_templates t
 where t.name = 'Standard data production agreement'
   and t.version = (select max(x.version) from public.agreement_templates x where x.name = t.name)
   and t.body like '%Datafield%';
