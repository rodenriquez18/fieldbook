import { NextResponse, type NextRequest } from 'next/server';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

/**
 * The monthly shipping and receiving log as CSV (decision 0006): ?org=<id>&month=YYYY-MM. The
 * database returns rows only to the company's members and Tenkara staff.
 */
export async function GET(request: NextRequest) {
  await requireActiveUser();
  const org = request.nextUrl.searchParams.get('org') ?? '';
  const month = request.nextUrl.searchParams.get('month') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(org) || !/^\d{4}-\d{2}$/.test(month))
    return new NextResponse('Not found', { status: 404 });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('shipping_receiving_log', {
    p_org: org,
    p_month: `${month}-01`,
  });
  if (error) return new NextResponse('Not found', { status: 404 });
  const header = [
    'direction',
    'date',
    'what',
    'lot_or_samples',
    'quantity',
    'from_or_to',
    'carrier',
    'tracking',
    'condition',
  ];
  const lines = (data ?? []).map((r) =>
    [
      r.direction,
      r.happened_on,
      r.what,
      r.lot_or_samples,
      r.quantity,
      r.counterpart,
      r.carrier,
      r.tracking,
      r.condition,
    ]
      .map(cell)
      .join(','),
  );
  return new NextResponse([header.join(','), ...lines].join('\n') + '\n', {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="shipping-receiving-${month}.csv"`,
    },
  });
}
