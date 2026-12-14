-- M11 payment screens: what is payable, paid and outstanding per assignment (real programs only),
-- for those who may see earnings (QA-030): Datafield staff, the company owner, or members the owner
-- allowed. Synthetic programs never appear (QA-053, QA-059).
create function public.payment_overview(p_assignment uuid default null)
returns table (assignment_id uuid, program_id uuid, program_code text, organization_id uuid, organization_code text,
               currency text, payable_minor bigint, paid_minor bigint, outstanding_minor bigint, open_items integer,
               invoice_required boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, p.id, p.code, o.id, o.code,
         coalesce((select l.currency from public.ledger_entries l where l.assignment_id = a.id limit 1),
                  (select ag.currency from public.agreements ag where ag.program_id = a.program_id
                     and ag.organization_id = a.organization_id order by ag.version desc limit 1)),
         private.ledger_sum('ledger_entries', a.id, array['payable', 'void']::public.ledger_kind[])
           - private.ledger_sum('ledger_entries', a.id, array['void']::public.ledger_kind[], 'void:earned:%'),
         coalesce((select sum(x.amount_minor) from public.payments x where x.assignment_id = a.id), 0)::bigint,
         public.assignment_outstanding(a.id),
         (select count(*)::int from public.reconciliation_items ri where ri.assignment_id = a.id and ri.status = 'open'),
         coalesce((private.accepted_agreement(a.program_id, a.organization_id)).invoice_required, false)
    from public.assignments a
    join public.programs p on p.id = a.program_id and p.program_type = 'real'
    join public.organizations o on o.id = a.organization_id
   where (p_assignment is null or a.id = p_assignment)
     and private.can_see_earnings(a.organization_id)
     and (exists (select 1 from public.ledger_entries l where l.assignment_id = a.id)
          or exists (select 1 from public.payments x where x.assignment_id = a.id))
   order by o.code, p.code;
$$;

revoke all on function public.payment_overview(uuid) from public, anon, authenticated;
grant execute on function public.payment_overview(uuid) to authenticated;
