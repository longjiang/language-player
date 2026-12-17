import { redirect } from 'next/navigation';

/**
 * `/index` — the public landing experience (SPEC-146 § Entry points 4).
 *
 * `/` normally redirects an authenticated visitor into the app, so the logo's
 * second activation on the dashboard uses this alias to reach the same landing
 * page with the explicit `landing=1` exception.
 */
export default function IndexPage() {
  redirect('/?landing=1');
}
