import { NextResponse } from 'next/server';
import { loadCateringForm } from '@/lib/server/catering';

export const dynamic = 'force-dynamic';

/** GET: the catering form customers fill in (public). */
export async function GET() {
  const form = await loadCateringForm();
  return NextResponse.json({ data: form }, { headers: { 'Cache-Control': 'no-store' } });
}
