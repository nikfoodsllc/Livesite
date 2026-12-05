import { NextRequest, NextResponse } from 'next/server';
import { cleanCateringRequest } from '@/lib/catering';
import { generateOrderId } from '@/lib/orderHelpers';
import { insertCateringRequest, loadCateringForm, pacificToday, recordTeamEmail } from '@/lib/server/catering';
import { adminCateringUrl, sendCateringRequestEmail } from '@/lib/cateringEmail';
import { clientIp, consume } from '@/lib/server/authRateLimit';

export const dynamic = 'force-dynamic';

/**
 * POST { contact: {name, phone, email}, answers: { [questionId]: string | string[] }, website? }
 * A customer sends the catering form (public, no login). Saved, then the team is emailed and the customer gets a copy of what they sent.
 * `website` is a hidden box only bots fill: such a request is answered as sent but not saved.
 * Limits: 5 requests an hour per address and 3 an hour per email.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 400 });
    if (typeof body.website === 'string' && body.website.trim()) return NextResponse.json({ data: { requestNo: generateOrderId() } });

    const form = await loadCateringForm();
    const checked = cleanCateringRequest(form, body, pacificToday());
    if (!checked.ok) return NextResponse.json({ error: checked.error, field: checked.field }, { status: 400 });
    const { contact, answers, eventDate } = checked.request;

    const limits = [{ key: `catering:ip:${clientIp(request)}`, max: 5, windowSec: 3600 }];
    if (contact.email) limits.push({ key: `catering:email:${contact.email}`, max: 3, windowSec: 3600 });
    const rate = await consume(limits);
    if (!rate.ok) {
      return NextResponse.json({ error: 'Too many requests. Please try again later or call us.' }, { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } });
    }

    const now = new Date();
    const saved = await insertCateringRequest({ status: 'new', source: 'website', contact, eventDate, answers, items: [], notes: '', createdAt: now, updatedAt: now });
    const sent = await sendCateringRequestEmail({ requestNo: saved.requestNo, contact, eventDate, answers, adminUrl: adminCateringUrl(saved.requestNo) });
    if (!sent.success) console.error(`[catering] Team email for ${saved.requestNo} failed: ${sent.error}`);
    await recordTeamEmail(saved.requestNo, sent);
    // the customer's own copy of what they picked (only when they gave an email)
    if (contact.email) {
      await new Promise((resolve) => setTimeout(resolve, 700)); // Resend allows about 2 sends a second
      const copy = await sendCateringRequestEmail({ requestNo: saved.requestNo, contact, eventDate, answers }, 'customer');
      if (!copy.success) console.error(`[catering] Customer email for ${saved.requestNo} failed: ${copy.error}`);
      await recordTeamEmail(saved.requestNo, copy, 'customerEmail');
    }
    return NextResponse.json({ data: { requestNo: saved.requestNo } }, { status: 201 });
  } catch (error) {
    console.error('[catering] POST /api/catering/requests failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
