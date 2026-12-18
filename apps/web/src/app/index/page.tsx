import { redirect } from 'next/navigation';

/**
 * `/index` — the public landing experience (SPEC-146 § Entry points 4).
 *
 * `/` normally redirects an authenticated visitor into the app, so the logo's
 * second activation on the dashboard uses this alias to reach the same landing
 * page with the explicit `landing=1` exception.
 */
// Keep this redirect route dynamic. As a prerendered page it produced a
// `server/app/index.meta` artifact that Netlify's Next runtime expected during
// prerender assembly but was absent in the Netlify build (the local build did
// emit it). Resolving the redirect at request time removes that artifact from
// the prerender manifest entirely.
export const dynamic = 'force-dynamic';

export default function IndexPage() {
  redirect('/?landing=1');
}
