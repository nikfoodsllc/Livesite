import { db } from '@/lib/server/db';
import { generateOrderId } from '@/lib/orderHelpers';
import { DEFAULT_CATERING_FORM, cleanCateringForm, type CateringAnswer, type CateringContact, type CateringForm, type CateringItem, type CateringStatus } from '@/lib/catering';

/**
 * Catering storage (shared DB; the admin reads and edits the same collections):
 *   cateringForm      one document _id 'main': the form the team set up (DEFAULT_CATERING_FORM until saved)
 *   cateringRequests  one document per request (sent from the website, or added by the team)
 */
/** Today in Pacific time as YYYY-MM-DD (event dates before it are refused). */
export function pacificToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export const FORM_COLLECTION = 'cateringForm';
export const REQUESTS_COLLECTION = 'cateringRequests';

export interface CateringRequestDoc {
  requestNo: string;
  status: CateringStatus;
  source: 'website' | 'admin';
  contact: CateringContact;
  eventDate: string;
  answers: CateringAnswer[];
  /** the final, agreed catering order (filled in by the team) */
  items: CateringItem[];
  /** the team's own notes */
  notes: string;
  teamEmail?: { sentAt?: Date; error?: string };
  customerEmail?: { sentAt?: Date; error?: string };
  createdAt: Date;
  updatedAt: Date;
}

/** The form customers see. A broken saved form falls back to the default (never an empty page). */
export async function loadCateringForm(): Promise<CateringForm> {
  try {
    const col = await db.getCollectionForOperations<{ _id: string } & CateringForm>(FORM_COLLECTION);
    const saved = await col.findOne({ _id: 'main' } as never);
    if (!saved) return DEFAULT_CATERING_FORM;
    const checked = cleanCateringForm(saved);
    return checked.ok ? checked.form : DEFAULT_CATERING_FORM;
  } catch (error) {
    console.error('[catering] Could not load the form, using the default', error instanceof Error ? error.message : error);
    return DEFAULT_CATERING_FORM;
  }
}

let indexReady = false;
async function requests() {
  const col = await db.getCollectionForOperations<CateringRequestDoc>(REQUESTS_COLLECTION);
  if (!indexReady) {
    await col.createIndex({ requestNo: 1 }, { unique: true }).catch(() => undefined);
    await col.createIndex({ createdAt: -1 }).catch(() => undefined);
    indexReady = true;
  }
  return col;
}

/** The normal order number (ORD-...), like every other order (older requests are renumbered by the admin list). */
export function makeRequestNo(): string {
  return generateOrderId();
}

/** Saves a new request with a unique number (tries again on the very rare clash). */
export async function insertCateringRequest(doc: Omit<CateringRequestDoc, 'requestNo'>): Promise<CateringRequestDoc> {
  const col = await requests();
  for (let attempt = 0; ; attempt++) {
    const full = { ...doc, requestNo: makeRequestNo() };
    try {
      await col.insertOne(full as never);
      return full;
    } catch (error) {
      if ((error as { code?: number }).code !== 11000 || attempt >= 4) throw error;
    }
  }
}

export async function recordTeamEmail(requestNo: string, result: { success: boolean; error?: string }, field: 'teamEmail' | 'customerEmail' = 'teamEmail'): Promise<void> {
  try {
    const col = await requests();
    await col.updateOne({ requestNo } as never, { $set: { [field]: result.success ? { sentAt: new Date() } : { error: result.error ?? 'failed' } } } as never);
  } catch {
    /* only a record */
  }
}
