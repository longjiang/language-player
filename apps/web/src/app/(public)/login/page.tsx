'use client';

import { useState, Suspense } from 'react';
import { getSession, signIn } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useT } from '@/hooks/use-t';
import { Button } from '@/components/ui/button';
import { AlertCircle, Loader2 } from 'lucide-react';
import { getDashboardUrl } from '@/lib/last-language-pair';
import { getUserSettings } from '@langplayer/api-client';

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useT();
  const explicitCallbackUrl = searchParams.get('callbackUrl');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const result = await signIn('credentials', {
        email,
        password,
        redirect: false,
      });

      if (result?.error) {
        if (result.code === 'email_not_confirmed') {
          router.push(`/register?verifyEmail=${encodeURIComponent(email)}`);
          return;
        }
        if (result.code === 'auth_unreachable') {
          setError(t('error.auth_unreachable'));
          return;
        }
        setError(t('error.invalid_credentials'));
      } else if (result?.ok) {
        // Immediately after login, land on the last-used L1/L2 pair across
        // devices (stored in the cloud settings). An explicit callbackUrl (a
        // gated deep link like /watch/...) wins; otherwise prefer the restored
        // pair, falling back to the explore URL / language-select when the
        // learner has never used Language Player (last-language-pair.ts).
        let target = explicitCallbackUrl;
        if (!target) {
          try {
            // The apiClient's token ref is updated by the session provider
            // effect, which can lag the signIn() promise by a tick. Read the
            // fresh session and pass its token explicitly so the first
            // post-login settings request is not a 401.
            const session = await getSession();
            const token = (session?.user as { accessToken?: string } | undefined)
              ?.accessToken;
            // No token yet means the session is not readable; skip the request
            // rather than send a guaranteed-401 tokenless call.
            const res = token ? await getUserSettings(token) : null;
            const pair = res?.settings_v2?.languagePair;
            target = pair?.l1 && pair?.l2
              ? `/${pair.l1}/${pair.l2}/dashboard`
              : getDashboardUrl();
          } catch {
            target = getDashboardUrl();
          }
        }
        router.push(target);
        router.refresh();
      }
    } catch {
      setError(t('error.something_went_wrong'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-lg">
        <h1 className="text-2xl font-bold">{t('title.welcome_back')}</h1>
        <p className="mt-2 text-muted-foreground">{t('msg.log_in_to_continue')}</p>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="email" className="block text-sm font-medium">
              {t('placeholder.email')}
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-input bg-background px-4 py-2.5 text-sm transition-colors placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/20"
              placeholder={t('placeholder.email')}
              required
              autoComplete="email"
            />
          </div>
          <div>
            <label htmlFor="password" className="block text-sm font-medium">
              {t('placeholder.password')}
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-input bg-background px-4 py-2.5 text-sm transition-colors placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/20"
              placeholder="••••••••"
              required
              autoComplete="current-password"
            />
          </div>
          <div className="flex items-center justify-between text-sm">
            <Link href="/forgot-password" className="text-primary hover:underline">
              {t('action.forgot_password')}
            </Link>
          </div>
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? t('msg.logging_in') : t('action.log_in')}
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          {t('msg.dont_have_account')}{' '}
          <Link href="/register" className="font-medium text-primary hover:underline">
            {t('action.sign_up')}
          </Link>
        </p>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>}>
      <LoginForm />
    </Suspense>
  );
}
