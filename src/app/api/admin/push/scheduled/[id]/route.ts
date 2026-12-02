import { NextRequest, NextResponse } from 'next/server';
import { requireAdminWithId } from '@/lib/adminAuth';
import { cancelScheduled } from '@/lib/server/push/scheduled';

export const dynamic = 'force-dynamic';

/** DELETE: cancel a scheduled notification that has not gone out yet. */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAdminWithId(request);
  if ('error' in auth) return auth.error;
  const { id } = await params;
  const r = await cancelScheduled(id, auth.adminId);
  if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
  return NextResponse.json({ success: true });
}
