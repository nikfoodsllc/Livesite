import { NextRequest, NextResponse } from 'next/server';
import { jwtHandler } from '@/lib/jwt';
import { usesAppRecently } from '@/lib/server/appUsage';

/** GET /api/account/app-usage: { usesApp } for the signed-in customer (the website then skips its "Get the app" popup). */
export async function GET(request: NextRequest) {
  const header = request.headers.get('authorization') || '';
  const decoded = header.startsWith('Bearer ') ? jwtHandler.verifyToken(header.substring(7)) : null;
  const userId = decoded?.success && decoded.payload ? String(decoded.payload.userId) : null;
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    return NextResponse.json({ success: true, data: { usesApp: await usesAppRecently(userId) } }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    // never block the page: unknown counts as "no app"
    return NextResponse.json({ success: true, data: { usesApp: false } });
  }
}
