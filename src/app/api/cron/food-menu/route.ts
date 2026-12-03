import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { switchOffWaitingCategories } from '@/lib/server/menu/waitingForNewMenu';
import { invalidateHomeMenuCache } from '@/lib/server/menu/homeMenuCache';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Run by Vercel Cron every 5 minutes (vercel.json): switches the Food Menu (any day-wise category with locked rows) to Unavailable
 * once its open days hold only locked rows, i.e. the week's menu is over (see lib/server/menu/waitingForNewMenu.ts). Never switches
 * anything on. Vercel sends "Authorization: Bearer <CRON_SECRET>"; otherwise only a logged-in admin can call it.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  const isCron = Boolean(secret) && request.headers.get('authorization') === `Bearer ${secret}`;
  if (!isCron) {
    const denied = requireAdmin(request);
    if (denied) return denied;
  }
  try {
    const result = await switchOffWaitingCategories();
    if (result.switchedOff.length > 0) {
      invalidateHomeMenuCache();
      console.log('[food-menu] switched to Unavailable (week menu over):', result.switchedOff.join(', '));
    }
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    console.error('[food-menu] run failed', error instanceof Error ? error.message : String(error));
    return NextResponse.json({ success: false, error: 'Food menu check failed' }, { status: 500 });
  }
}
