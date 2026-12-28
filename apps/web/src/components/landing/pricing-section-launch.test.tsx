// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PricingSection } from './pricing-section';

const mocks = vi.hoisted(() => ({
  pair: null as { l1: string; l2: string } | null,
  coupon: null as null | { code: string; percentOff: number; regularCents: number; finalCents: number; expiresAt: string },
}));
vi.mock('next-intl', () => ({ useLocale: () => 'en' }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/lib/last-language-pair', () => ({ getLastLanguagePair: () => mocks.pair }));
vi.mock('@/hooks/use-featured-coupon', () => ({
  useFeaturedCoupon: () => ({ coupon: mocks.coupon, loaded: true }),
  couponTitle: () => 'Offer',
  formatCouponDate: () => 'Date',
}));

afterEach(() => { cleanup(); mocks.pair = null; mocks.coupon = null; });

it('explains eligible trial and all-language membership and retains the existing signup/upgrade routes', () => {
  render(<PricingSection refreshed />);
  expect(screen.getByText('landing.trial_included')).toBeTruthy();
  expect(screen.getByText('landing.pricing_intro')).toBeTruthy();
  const disclosure = screen.getByText('pricing.free_vs_pro').closest('details');
  expect(disclosure?.hasAttribute('open')).toBe(false);
  expect(disclosure?.querySelector('table')).toBeTruthy();
  expect(screen.getByText('landing.pro_all_languages')).toBeTruthy();
  expect(screen.getByText('landing.money_back_guarantee')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'action.contact_us' })).toBeNull();
  expect(screen.getByRole('link', { name: 'landing.get_started' }).getAttribute('href')).toBe('/register');
  expect(screen.getByRole('link', { name: 'action.go_pro' }).getAttribute('href')).toBe('/language-select');
});

it('keeps the featured lifetime coupon price and upgrade path for an existing language pair', () => {
  mocks.pair = { l1: 'en', l2: 'ja' };
  mocks.coupon = { code: 'TEST25', percentOff: 25, regularCents: 16900, finalCents: 12675, expiresAt: '2026-12-31' };
  render(<PricingSection refreshed />);
  expect(screen.getByText('US$169')).toBeTruthy();
  expect(screen.getByText('US$126.75')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'action.go_pro' }).getAttribute('href')).toBe('/en/ja/go-pro?coupon=TEST25');
});
