import { NextResponse, type NextRequest } from 'next/server';
import { requireActiveUser } from '@/lib/auth/session';

/**
 * The device test's connection check (spec: Manufacturer qualification, "test capture and upload from
 * the actual work areas"). GET answers at once (round-trip time); POST takes up to 2 MB of test data,
 * reads it all and throws it away, so the phone can time a real upload. Signed-in people only;
 * nothing is stored.
 */
const LIMIT = 2 * 1024 * 1024;

export async function GET() {
  await requireActiveUser();
  return new NextResponse(null, { status: 204, headers: { 'cache-control': 'no-store' } });
}

export async function POST(request: NextRequest) {
  await requireActiveUser();
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > LIMIT) return new NextResponse('Too large', { status: 413 });
  let bytes = 0;
  const reader = request.body?.getReader();
  if (reader)
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > LIMIT) return new NextResponse('Too large', { status: 413 });
    }
  return NextResponse.json({ bytes }, { headers: { 'cache-control': 'no-store' } });
}
