import { NextRequest, NextResponse } from 'next/server';
import { addressDetails } from '@/lib/server/googlePlaces';

export async function GET(request: NextRequest) {
  try {
    // Get place_id from query params
    const { searchParams } = new URL(request.url);
    const placeId = searchParams.get('place_id');

    if (!placeId || !/^[A-Za-z0-9_-]{10,300}$/.test(placeId)) {
      return NextResponse.json(
        { error: 'place_id parameter is required' },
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

    // Google Places API (New) (see lib/server/googlePlaces.ts)
    let formattedDetails;
    try {
      formattedDetails = await addressDetails(placeId, apiKey, searchParams.get('sessiontoken'));
    } catch (err) {
      console.error('Google Places Details API error:', err instanceof Error ? err.message : String(err));
      return NextResponse.json({ error: 'Failed to fetch place details' }, { status: 502 });
    }

    return NextResponse.json(
      {
        data: formattedDetails,
        message: 'Place details fetched successfully',
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('Place details error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
