-- Judgment calls (Sam's process protocol, Dec 16; ADR 0009): a fifth variable role beside
-- independent, controlled, dependent and observed. A judgment is the operator's own call during a
-- run (for example "the wet mix is done", what they saw and felt, how sure they are on 1 to 5).
-- On its own: a new enum value can't be used in the transaction that adds it.
alter type public.variable_role add value if not exists 'judgment';

-- How sure the operator is, 1 to 5 (Sam's protocol). Its own dimension: never converted to or from
-- another rating scale.
insert into public.units (code, dimension, to_base_factor, to_base_offset, sort_order)
values ('rating 1-5', 'confidence', 1, 0, 3)
on conflict (code) do nothing;
