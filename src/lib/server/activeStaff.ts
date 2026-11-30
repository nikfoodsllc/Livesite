import { ObjectId } from 'mongodb';
import { jwtHandler } from '@/lib/jwt';
import { db } from '@/lib/server/db';

/** Deactivated admins/packers lose access at once (their 90-day sign-in alone is not enough). Missing account = no access. */
export async function isStaffStillActive(userId: string): Promise<boolean> {
  if (!ObjectId.isValid(userId)) return false;
  const r = await db.readOne<Record<string, unknown>>('users', { _id: new ObjectId(userId) });
  if (!r.success) throw new Error(r.error || 'lookup failed');
  return Boolean(r.data) && (r.data as { isActive?: boolean }).isActive !== false;
}

/** The staff user id in a valid admin/packer token; null for no token, a bad token or a customer's token. */
export function staffIdFromAuthHeader(header: string | null): string | null {
  if (!header?.startsWith('Bearer ')) return null;
  const v = jwtHandler.verifyToken(header.substring(7));
  const p = v.success ? v.payload : undefined;
  const role = String(p?.role ?? '');
  return p && (role === 'admin' || role === 'packer') && p.userId ? String(p.userId) : null;
}
