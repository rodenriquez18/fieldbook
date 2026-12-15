-- Production and incident photos (spec Data model: "Evidence attaches to a run, a sample, an
-- observation or an incident, so production media doesn't need a check-in"; Incidents and safety:
-- an incident carries "what happened, photos, actions taken").
--
-- Production photos are run-level evidence (no sample or observation), which register_evidence
-- already accepts. Incident photos are run-level evidence linked to the incident here, by the person
-- who took them, on the same run. Links are append-only.

create table public.incident_evidence (
  incident_id uuid not null references public.incidents (id) on delete restrict,
  evidence_id uuid primary key references public.evidence (id) on delete restrict,
  created_at timestamptz not null default now()
);
create index incident_evidence_incident on public.incident_evidence (incident_id);
create trigger incident_evidence_append_only before update or delete on public.incident_evidence
  for each row execute function private.refuse_change();

alter table public.incident_evidence enable row level security;
create policy incident_evidence_select on public.incident_evidence for select to authenticated
  using (exists (select 1 from public.incidents i where i.id = incident_id and private.can_read_run(i.run_id)));
revoke all on public.incident_evidence from anon, authenticated;
grant select on public.incident_evidence to authenticated;

create function public.attach_incident_evidence(p_incident uuid, p_evidence uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.incidents;
  e public.evidence;
begin
  select * into i from public.incidents where id = p_incident;
  select * into e from public.evidence where id = p_evidence;
  if i.id is null or not private.can_record_on_run(i.run_id) then
    raise exception 'incident not found' using errcode = 'no_data_found';
  end if;
  if e.id is null or e.uploaded_by is distinct from auth.uid() then
    raise exception 'evidence not found' using errcode = 'no_data_found';
  end if;
  if e.run_id <> i.run_id or e.sample_id is not null or e.observation_id is not null then
    raise exception 'an incident photo is a photo of the same run, not of a sample check' using errcode = 'check_violation';
  end if;
  insert into public.incident_evidence (incident_id, evidence_id) values (p_incident, p_evidence)
  on conflict (evidence_id) do nothing;
end;
$$;

revoke all on function public.attach_incident_evidence(uuid, uuid) from public, anon, authenticated;
grant execute on function public.attach_incident_evidence(uuid, uuid) to authenticated;
