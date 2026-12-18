// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const state = vi.hoisted(() => ({
  sessionStatus: 'authenticated' as 'authenticated' | 'unauthenticated' | 'loading',
  counts: { newCount: 2, againCount: 0, reviewCount: 3 },
  totalDue: 5,
  push: vi.fn(),
}));

vi.mock('next-auth/react', () => ({
  useSession: () => (
    state.sessionStatus === 'authenticated'
      ? { data: { user: { id: 'u1' } }, status: 'authenticated' }
      : { data: null, status: state.sessionStatus }
  ),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/en/es/dashboard',
  useRouter: () => ({ push: state.push }),
}));
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children?: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({
    l1: { code: 'en', name: 'English', direction: 'ltr' },
    l2: { code: 'es', name: 'Spanish' },
  }),
}));
vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}));
vi.mock('@/hooks/use-review-counts', () => ({
  useReviewCounts: () => ({
    counts: state.counts,
    totalDue: state.totalDue,
    reviewHref: '/en/es/review',
    loaded: true,
  }),
}));

import { ReviewWidget } from './review-widget';

beforeEach(() => {
  vi.clearAllMocks();
  state.sessionStatus = 'authenticated';
  state.counts = { newCount: 2, againCount: 0, reviewCount: 3 };
  state.totalDue = 5;
});

afterEach(cleanup);

describe('ReviewWidget (SPEC-146)', () => {
  it('shows labelled new/learning/review counts, total due, and no page controls', () => {
    render(<ReviewWidget />);
    expect(screen.getByText('dashboard.review_new')).toBeTruthy();
    expect(screen.getByText('dashboard.review_learning')).toBeTruthy();
    expect(screen.getByText('dashboard.review_review')).toBeTruthy();
    expect(screen.getByText('dashboard.review_total:{"count":5}')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'title.review' }).getAttribute('href')).toBe('/en/es/review');
    // The whole body is also a link to Review, in addition to the header chevron.
    const openLinks = screen.getAllByRole('link', { name: 'dashboard.open_section:{"title":"title.review"}' });
    expect(openLinks).toHaveLength(2);
    expect(openLinks.some((link) => link.className.includes('absolute inset-0'))).toBe(true);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByText('dashboard.caught_up')).toBeNull();
  });

  it('keeps zero due distinct: zero counts, caught up and Add saved words', () => {
    state.counts = { newCount: 0, againCount: 0, reviewCount: 0 };
    state.totalDue = 0;
    render(<ReviewWidget />);
    expect(screen.getByText('dashboard.caught_up')).toBeTruthy();
    const add = screen.getByRole('link', { name: 'action.add_saved_words' });
    expect(add.getAttribute('href')).toBe('/en/es/saved-words');
    expect(add.className).toContain('relative z-20');
    expect(screen.getAllByText('0')).toHaveLength(3);
  });

  it('offers sign-in instead of false zero counts when signed out', () => {
    state.sessionStatus = 'unauthenticated';
    render(<ReviewWidget />);
    fireEvent.click(screen.getByRole('button', { name: 'action.sign_in' }));
    expect(state.push).toHaveBeenCalledWith('/login?callbackUrl=%2Fen%2Fes%2Fdashboard');
    expect(screen.queryByText('dashboard.caught_up')).toBeNull();
  });

  it('uses larger number typography in the 2×1 variant', () => {
    render(<ReviewWidget size={{ cols: 2, rows: 1 }} />);
    expect(screen.getByText('2').className).toContain('text-4xl');
    expect(screen.getByText('2').className).toContain('text-blue-500');
    expect(screen.getByText('3').className).toContain('text-green-500');
    // No dots are rendered; color is on the numbers and labels are text.
    expect(screen.getByText('dashboard.review_new')).toBeTruthy();
  });
});
