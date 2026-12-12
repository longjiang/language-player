import { NextResponse } from 'next/server';
import { getVideoFacets } from '@/lib/video-service';
import { EMPTY_CONTENT_FACETS } from '@langplayer/shared';

/**
 * Proxy API route: /api/videos/facets?l2=es
 *
 * Returns the categories and locales present in the language's catalog
 * (SPEC-140), which populate the explore filter menus. The values are cached
 * per language on the Flask side for 5 minutes.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const l2 = searchParams.get('l2');
  if (!l2) {
    return NextResponse.json(EMPTY_CONTENT_FACETS, { status: 400 });
  }
  return NextResponse.json(await getVideoFacets(l2));
}
