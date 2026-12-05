import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, requireAdminWithId } from '@/lib/adminAuth';
import { createScheduled, listScheduled } from '@/lib/server/push/scheduled';

export const dynamic = 'force-dynamic';

/** GET: the app notifications waiting to go out, and recent ones that did not (failed, missed, cancelled). */
export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    return NextResponse.json({ success: true, data: await listScheduled() });
  } catch (error) {
    console.error('[push-scheduled] list failed', error instanceof Error ? error.message : String(error));
    return NextResponse.json({ success: false, error: 'Could not load scheduled notifications' }, { status: 500 });
  }
}

/** POST { title, body, sendAt (ISO), userIds?, kind?, platform?, adminName? }: schedule a notification (to everyone on the menu alerts list, to the chosen customers, or kind 'update': the app update notice for platform ios/android). */
export async function POST(request: NextRequest) {
  const auth = requireAdminWithId(request);
  if ('error' in auth) return auth.error;
  const body = (await request.json().catch(() => ({}))) as { title?: unknown; body?: unknown; sendAt?: unknown; userIds?: unknown; kind?: unknown; platform?: unknown; adminName?: unknown };
  const r = await createScheduled({ title: body.title, body: body.body, sendAt: body.sendAt, userIds: body.userIds, kind: body.kind, platform: body.platform, adminId: auth.adminId, adminName: typeof body.adminName === 'string' ? body.adminName.slice(0, 60) : '' });
  if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
  return NextResponse.json({ success: true, data: r.row });
}
