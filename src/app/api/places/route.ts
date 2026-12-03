import { NextRequest, NextResponse } from 'next/server';
import { autocompleteAddress } from '@/lib/server/googlePlaces';

export async function GET(request: NextRequest) {
  try {
    // Get search input from query params
    const { searchParams } = new URL(request.url);
    const input = searchParams.get('input');

    if (!input || input.trim().length < 3) {
      return NextResponse.json(
        { error: 'Search input must be at least 3 characters' },
        { status: 400 }
      );
    }

    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      console.error('GOOGLE_MAPS_API_KEY is not configured');
      return NextResponse.json(
        { error: 'Google Maps API key is not configured' },
        { status: 500 }
      );
    }

    // Google Places API (New), Washington addresses only (see lib/server/googlePlaces.ts)
    let predictions;
    try {
      predictions = await autocompleteAddress(input.trim(), apiKey, searchParams.get('sessiontoken'));
    } catch (err) {
      console.error('Google Places API error:', err instanceof Error ? err.message : String(err));
      return NextResponse.json({ error: 'Failed to fetch address suggestions' }, { status: 502 });
    }

    return NextResponse.json(
      {
        data: {
          data: {
            predictions,
          },
        },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('Places autocomplete error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
