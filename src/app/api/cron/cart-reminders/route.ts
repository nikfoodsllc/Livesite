import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { runCartReminders } from '@/lib/server/cartReminders';
import { runAbandonedAlerts } from '@/lib/server/abandonedAlerts';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Run by Vercel Cron every 5 minutes (vercel.json): sends the cart reminder to customers who left checkout about 30 minutes
 * ago (see lib/server/cartReminders.ts). Vercel sends "Authorization: Bearer <CRON_SECRET>"; otherwise only a logged-in admin
 * can call it. Does nothing unless CART_REMINDER is on (or dry, which only counts). Answers with counts, never addresses.
 * The same run sends the team's "Admin Alert - Abandoned Checkout" emails (lib/server/abandonedAlerts.ts, ABANDONED_ALERT switch).
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  const isCron = Boolean(secret) && request.headers.get('authorization') === `Bearer ${secret}`;
  if (!isCron) {
    const denied = requireAdmin(request);
    if (denied) return denied;
  }
  // the team alert runs first and on its own: a failing reminder must not stop it (and the other way round)
  const adminAlerts = await runAbandonedAlerts().catch((error) => {
    console.error('[abandoned-alert] run failed', error instanceof Error ? error.message : String(error));
    return { error: 'Abandoned checkout alerts failed' };
  });
  try {
    return NextResponse.json({ success: true, data: { ...(await runCartReminders()), adminAlerts } });
  } catch (error) {
    console.error('[cart-reminders] run failed', error instanceof Error ? error.message : String(error));
    return NextResponse.json({ success: false, error: 'Cart reminders failed', data: { adminAlerts } }, { status: 500 });
  }
}
