import { coverFor } from '@/lib/share-metadata';
// Old social clients may cache these links. Never process their query or generate images.
export function GET(): Response {
  const asset = coverFor('brand');
  if (!asset) return new Response(null, { status: 404 });
  return new Response(null, { status: 308, headers: {
    Location: asset.url,
    'Cache-Control': 'public, max-age=86400, s-maxage=86400',
  } });
}
