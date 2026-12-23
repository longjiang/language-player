import { afterEach, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import SupportPage from './page';

const mocks = vi.hoisted(() => ({ acceptLanguage: 'en', translations: vi.fn() }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'accept-language': mocks.acceptLanguage }),
}));
vi.mock('next-intl/server', () => ({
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
  expect(html).not.toContain('>support@zerotohero.ca<');
  expect(html).toContain('title="support@zerotohero.ca"');
  expect(html).toContain('href="/docs?l1=fr"');
  expect(html).toContain('href="https://discord.gg/D7vKcuKXuA"');
  expect(html.indexOf('mailto:support@zerotohero.ca')).toBeLessThan(html.indexOf('https://discord.gg/D7vKcuKXuA'));
  expect(html.indexOf('https://discord.gg/D7vKcuKXuA')).toBeLessThan(html.indexOf('/docs?l1=fr'));
  expect(html).toContain('sm:grid-cols-2');
  expect(html).toContain('sm:col-span-2');
  expect(mocks.translations).toHaveBeenCalledWith('fr');
});
it('uses the browser preference and Arabic direction for an unsupported query', async () => {
  mocks.acceptLanguage = 'ar';
  const html = renderToStaticMarkup(await SupportPage({ searchParams: Promise.resolve({ l1: 'invalid' }) }));
  expect(html).toContain('lang="ar" dir="rtl"');
  expect(html).toContain('href="/docs?l1=ar"');
  expect(mocks.translations).toHaveBeenCalledWith('ar');
});
