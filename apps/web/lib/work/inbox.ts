import 'server-only';
import { createClient } from '@/lib/supabase/server';
import type { InboxItem } from '@/components/work/inbox-list';

/** The signed-in person's company notifications with their own read state (RLS decides). */
export async function loadInbox(userId: string, limit: number): Promise<InboxItem[]> {
  const supabase = await createClient();
  const [{ data: items }, { data: reads }] = await Promise.all([
    supabase
      .from('inbox_items')
      .select('id, kind, program_code, ref, link, created_at')
      .order('created_at', { ascending: false })
      .limit(limit),
    supabase.from('inbox_reads').select('item_id').eq('user_id', userId),
  ]);
  const read = new Set((reads ?? []).map((r) => r.item_id));
  return (items ?? []).map((i) => ({ ...i, unread: !read.has(i.id) }));
}
