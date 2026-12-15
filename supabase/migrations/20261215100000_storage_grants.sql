-- M14 security review: the M13 storage tables kept Supabase's default table grants, including
-- TRUNCATE, which row-level security does not cover. Like every other table, they are now read-only
-- to signed-in users (RLS limits rows to Datafield staff) and closed to anonymous visitors; all
-- writes go through the worker's security-definer functions.
revoke all on public.retention_policies, public.drive_folders, public.file_copies, public.archive_events
  from anon, authenticated;
grant select on public.retention_policies, public.drive_folders, public.file_copies, public.archive_events
  to authenticated;
