-- Assignment-level checklist items (spec: Instructions and checklist > Assignment: "Agreement
-- signed · guidelines acknowledged · equipment registered and calibrated · all runs verified ·
-- payment released"). Read-only, computed from the records that already exist.
--
-- Each item is 'done', 'missing' or 'not_applicable' (payment, for synthetic and internal-test
-- programs, which never touch real money). Datafield staff see every assignment of the program; a
-- manufacturer sees only its own.

create function public.assignment_checklist(p_program uuid)
returns table (assignment_id uuid, organization_code text, agreement_signed text, guidelines_acknowledged text,
               equipment_calibrated text, runs_verified text, payment_released text)
language sql
stable
security definer
set search_path = ''
as $$
  with a as (
    select asg.*, o.code as org_code, p.program_type
      from public.assignments asg
      join public.organizations o on o.id = asg.organization_id
      join public.programs p on p.id = asg.program_id
     where asg.program_id = p_program
       and (private.is_datafield_staff() or private.is_member_of(asg.organization_id))
  ),
  settled as (
    select a.id,
           exists (select 1 from public.runs r where r.assignment_id = a.id) as has_runs,
           not exists (select 1 from public.runs r where r.assignment_id = a.id
                        and r.quality_status not in ('verified', 'incomplete', 'invalid')) as all_settled
      from a
  )
  select a.id, a.org_code,
    -- The latest agreement version is accepted and not withdrawn.
    case when exists (select 1 from public.agreements ag
                        join public.agreement_acceptances acc on acc.agreement_id = ag.id
                       where ag.program_id = a.program_id and ag.organization_id = a.organization_id
                         and ag.withdrawn_at is null
                         and ag.version = (select max(x.version) from public.agreements x
                                            where x.program_id = a.program_id and x.organization_id = a.organization_id
                                              and x.withdrawn_at is null))
         then 'done' else 'missing' end,
    -- Someone in the company has acknowledged the guidelines of the assignment's protocol version.
    case when exists (select 1 from public.guideline_acks g
                        join public.memberships m on m.user_id = g.user_id and m.organization_id = a.organization_id
                                                 and m.status = 'active'
                       where g.protocol_version_id = a.protocol_version_id)
         then 'done' else 'missing' end,
    -- At least one instrument registered, and every active one in calibration today.
    case when exists (select 1 from public.equipment e where e.organization_id = a.organization_id and e.retired_at is null)
          and not exists (select 1 from public.equipment e
                           where e.organization_id = a.organization_id and e.retired_at is null
                             and (e.calibration_valid_until is null or e.calibration_valid_until < current_date))
         then 'done' else 'missing' end,
    case when s.has_runs and s.all_settled then 'done' else 'missing' end,
    -- Real programs only: every run settled, something became payable, and every payment released.
    case when a.program_type <> 'real' then 'not_applicable'
         when s.has_runs and s.all_settled
          and exists (select 1 from public.ledger_entries l where l.assignment_id = a.id and l.kind = 'payable')
          and exists (select 1 from public.payments x where x.assignment_id = a.id)
          and not exists (select 1 from public.payments x where x.assignment_id = a.id
                           and x.status not in ('released', 'confirmed'))
          and public.assignment_outstanding(a.id) = 0
         then 'done' else 'missing' end
    from a join settled s on s.id = a.id
   order by a.org_code;
$$;

revoke all on function public.assignment_checklist(uuid) from public, anon, authenticated;
grant execute on function public.assignment_checklist(uuid) to authenticated;
