import { NextResponse, type NextRequest } from 'next/server';
import { isStaffStillActive, staffIdFromAuthHeader } from '@/lib/server/activeStaff';

/**
 * API requests signed in as an admin or packer (the admin panel's tools that run on this site, e.g. Create Order):
 * a deactivated account is refused at once. Customer and signed-out requests are not looked up.
 */
export async function proxy(request: NextRequest) {
  const staffId = staffIdFromAuthHeader(request.headers.get('authorization'));
  if (!staffId) return NextResponse.next();
  try {
    if (!(await isStaffStillActive(staffId))) {
      return NextResponse.json({ success: false, error: 'Your access has been turned off.', code: 'ACCOUNT_DEACTIVATED' }, { status: 401 });
    }
  } catch (err) {
    console.error('[proxy] staff check failed:', err);
  }
  return NextResponse.next();
}

export const config = { matcher: ['/api/:path*'] };
