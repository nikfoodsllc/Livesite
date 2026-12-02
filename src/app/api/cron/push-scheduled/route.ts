import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { runScheduledPushes } from '@/lib/server/push/scheduled';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Run by Vercel Cron every minute (vercel.json): sends the app notifications an admin scheduled whose time has come
 * (lib/server/push/scheduled.ts). Vercel sends "Authorization: Bearer <CRON_SECRET>"; otherwise only a logged-in admin can call it.
 * Answers with counts only.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  const isCron = Boolean(secret) && request.headers.get('authorization') === `Bearer ${secret}`;
  if (!isCron) {
    const denied = requireAdmin(request);
    if (denied) return denied;
  }
  try {
    return NextResponse.json({ success: true, data: await runScheduledPushes() });
  } catch (error) {
    console.error('[push-scheduled] run failed', error instanceof Error ? error.message : String(error));
    return NextResponse.json({ success: false, error: 'Scheduled notifications failed' }, { status: 500 });
  }
}
