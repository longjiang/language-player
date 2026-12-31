import { afterEach, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import SupportPage from './page';

const mocks = vi.hoisted(() => ({ acceptLanguage: 'en', translations: vi.fn() }));
vi.mock('next-auth/react', () => ({ useSession: () => ({ status: 'unauthenticated', data: null }) }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('../docs/docs-directory', () => ({ DocsDirectory: ({ l1 }: { l1: string }) => <><input placeholder="docs.search_placeholder"/><a href={`/docs/account/profile?l1=${l1}`}>Profile</a></> }));
vi.mock('@/components/docs/ask-ai-dialog', () => ({ AskAiButton: () => <button>action.ask_ai</button> }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'accept-language': mocks.acceptLanguage }),
}));
vi.mock('next-intl', () => ({ NextIntlClientProvider: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('next-intl/server', () => ({
  getMessages: async () => ({}),
  getTranslations: async (args: { locale: string }) => {
    mocks.translations(args.locale);
    return (key: string) => key;
  },
}));
afterEach(() => { mocks.acceptLanguage = 'en'; mocks.translations.mockClear(); });

it('renders accessible support links in server HTML with no learning language', async () => {
  const html = renderToStaticMarkup(await SupportPage({ searchParams: Promise.resolve({ l1: 'fr' }) }));
  expect(html).toContain('lang="fr"');
  expect(html).toContain('href="mailto:support@zerotohero.ca"');
  expect(html).toContain('>support@zerotohero.ca<');
  expect(html).toContain('title="support@zerotohero.ca"');
  expect(html).toContain('href="/docs/account/profile?l1=fr"');
  expect(html).toContain('href="https://discord.gg/D7vKcuKXuA"');
  expect(html.indexOf('mailto:support@zerotohero.ca')).toBeLessThan(html.indexOf('https://discord.gg/D7vKcuKXuA'));
  expect(html.indexOf('https://discord.gg/D7vKcuKXuA')).toBeLessThan(html.indexOf('/docs/account/profile?l1=fr'));
  expect(html).toContain('sm:grid-cols-2');
  expect(html).toContain('title.documentation');
  expect(html).toContain('msg.support_feedback_sign_in');
  expect(html).toContain('action.ask_ai');
  expect(html).not.toContain('action.browse');
  expect(html).toContain('placeholder="docs.search_placeholder"');
  expect(mocks.translations).toHaveBeenCalledWith('fr');
});
it('uses the browser preference and Arabic direction for an unsupported query', async () => {
  mocks.acceptLanguage = 'ar';
  const html = renderToStaticMarkup(await SupportPage({ searchParams: Promise.resolve({ l1: 'invalid' }) }));
  expect(html).toContain('lang="ar" dir="rtl"');
  expect(html).toContain('href="/docs/account/profile?l1=ar"');
  expect(mocks.translations).toHaveBeenCalledWith('ar');
});
