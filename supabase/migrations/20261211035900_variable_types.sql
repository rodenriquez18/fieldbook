-- M4.1 Every field type is in scope (spec: Experiment designer > Field types): number with unit,
-- text, single choice, multiple choice, yes/no, date/time, repeating table, photo, video,
-- instrument file, and conditional fields (a rule on any field, see variables.config).
-- New enum values are added in their own migration so later migrations can use them.
alter type public.variable_type add value if not exists 'multiple_choice';
alter type public.variable_type add value if not exists 'datetime';
alter type public.variable_type add value if not exists 'table';
alter type public.variable_type add value if not exists 'video';
alter type public.variable_type add value if not exists 'instrument_file';
