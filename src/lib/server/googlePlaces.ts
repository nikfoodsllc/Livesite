/**
 * Address search through Google's Places API (New) (places.googleapis.com/v1).
 * The answers are turned into the same shapes the older Places API gave, so the website, the admin
 * (Create Order / All Users, through its proxy) and the app keep working unchanged.
 */

const BASE = 'https://places.googleapis.com/v1';

/** Washington State (a little wider than the border; results outside WA are dropped below). */
const WASHINGTON = {
  rectangle: {
    low: { latitude: 45.54, longitude: -124.85 },
    high: { latitude: 49.01, longitude: -116.91 },
  },
};

export interface LegacyPrediction {
  place_id: string;
  description: string;
  structured_formatting?: { main_text: string; secondary_text: string };
}

export interface AddressDetails {
  street: string;
  town: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  lat: number;
  lng: number;
  full_address: string;
}

export class PlacesError extends Error {}

const cleanToken = (token: string | null | undefined): string | undefined =>
  token && /^[A-Za-z0-9_-]{8,100}$/.test(token) ? token : undefined;

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = body.error as { status?: string; message?: string } | undefined;
    throw new PlacesError(`${err?.status ?? res.status}: ${err?.message ?? 'request failed'}`);
  }
  return body;
}

type Suggestion = {
  placePrediction?: {
    placeId?: string;
    text?: { text?: string };
    structuredFormat?: { mainText?: { text?: string }; secondaryText?: { text?: string } };
  };
};

/** True when a suggestion is in Washington State ("..., WA 98109, USA" / "Seattle, WA, USA"). */
export function isWashington(text: string): boolean {
  return /,\s*WA\b/.test(text);
}

export function toLegacyPredictions(suggestions: Suggestion[]): LegacyPrediction[] {
  const out: LegacyPrediction[] = [];
  for (const s of suggestions) {
    const p = s.placePrediction;
    const description = p?.text?.text ?? '';
    if (!p?.placeId || !description || !isWashington(description)) continue;
    const main = p.structuredFormat?.mainText?.text;
    const secondary = p.structuredFormat?.secondaryText?.text ?? '';
    out.push({
      place_id: p.placeId,
      description,
      ...(main ? { structured_formatting: { main_text: main, secondary_text: secondary } } : {}),
    });
  }
  return out;
}

export async function autocompleteAddress(input: string, apiKey: string, sessionToken?: string | null): Promise<LegacyPrediction[]> {
  const token = cleanToken(sessionToken);
  const res = await fetch(`${BASE}/places:autocomplete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey },
    body: JSON.stringify({
      input,
      includedRegionCodes: ['us'],
      locationRestriction: WASHINGTON,
      includedPrimaryTypes: ['street_address', 'premise', 'subpremise'],
      ...(token ? { sessionToken: token } : {}),
    }),
    cache: 'no-store',
  });
  const body = await readJson(res);
  return toLegacyPredictions((body.suggestions as Suggestion[] | undefined) ?? []);
}

type Component = { longText?: string; shortText?: string; types?: string[] };

export function toAddressDetails(place: { addressComponents?: Component[]; formattedAddress?: string; location?: { latitude?: number; longitude?: number } }): AddressDetails {
  const comps = place.addressComponents ?? [];
  const get = (type: string, short = false) => {
    const c = comps.find((x) => x.types?.includes(type));
    return (short ? c?.shortText : c?.longText) ?? '';
  };
  const streetNumber = get('street_number');
  const route = get('route');
  return {
    street: streetNumber && route ? `${streetNumber} ${route}` : route || streetNumber,
    town: get('sublocality') || get('sublocality_level_1'),
    city: get('locality'),
    state: get('administrative_area_level_1'),
    country: get('country'),
    pincode: get('postal_code'),
    lat: place.location?.latitude ?? 0,
    lng: place.location?.longitude ?? 0,
    full_address: place.formattedAddress ?? '',
  };
}

export async function addressDetails(placeId: string, apiKey: string, sessionToken?: string | null): Promise<AddressDetails> {
  const token = cleanToken(sessionToken);
  const url = `${BASE}/places/${encodeURIComponent(placeId)}${token ? `?sessionToken=${token}` : ''}`;
  const res = await fetch(url, {
    headers: { 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': 'addressComponents,formattedAddress,location' },
    cache: 'no-store',
  });
  return toAddressDetails(await readJson(res));
}
