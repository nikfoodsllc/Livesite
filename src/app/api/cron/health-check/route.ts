import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { runHealthChecks } from '@/lib/server/health/run';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Run by Vercel Cron every 15 minutes (vercel.json): checks the database, payments, email, address search, routes, app
 * notifications, pictures, Apple sign-in and the sites, and emails the team about changes (lib/server/health/run.ts).
 * Vercel sends "Authorization: Bearer <CRON_SECRET>"; otherwise only a logged-in admin can call it, and then nothing is
 * emailed unless ?email=1 is added.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  const isCron = Boolean(secret) && request.headers.get('authorization') === `Bearer ${secret}`;
  if (!isCron) {
    const denied = requireAdmin(request);
    if (denied) return denied;
  }
  try {
    const sendEmails = isCron || new URL(request.url).searchParams.get('email') === '1';
    return NextResponse.json({ success: true, data: await runHealthChecks({ sendEmails }) });
  } catch (error) {
    console.error('[health] run failed', error instanceof Error ? error.message : String(error));
    return NextResponse.json({ success: false, error: 'Health check failed' }, { status: 500 });
  }
}
