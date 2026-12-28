'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useLocale } from 'next-intl';
import { Check, ChevronDown, Minus } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import {
  couponTitle,
  formatCouponDate,
  useFeaturedCoupon,
} from '@/hooks/use-featured-coupon';
import { getLastLanguagePair } from '@/lib/last-language-pair';
import { formatPriceAmount } from '@langplayer/shared';

type ComparisonValue = { kind: 'check' } | { kind: 'text'; key: string } | { kind: 'none' };

interface FeatureRow {
  labelKey: string;
  free: ComparisonValue;
  pro: ComparisonValue;
}

const FEATURE_ROWS: FeatureRow[] = [
  {
    labelKey: 'pricing.feature_library',
    free: { kind: 'check' },
    pro: { kind: 'check' },
  },
  {
    labelKey: 'pricing.feature_dictionary',
    free: { kind: 'check' },
    pro: { kind: 'check' },
  },
  {
    labelKey: 'pricing.feature_chinese_decomposition',
    free: { kind: 'check' },
    pro: { kind: 'check' },
  },
  {
    labelKey: 'pricing.feature_transcripts',
    free: { kind: 'text', key: 'pricing.free_transcripts' },
    pro: { kind: 'text', key: 'pricing.pro_transcripts' },
  },
  {
    labelKey: 'pricing.feature_word_examples',
    free: { kind: 'text', key: 'pricing.free_word_examples' },
    pro: { kind: 'text', key: 'pricing.pro_word_examples' },
  },
  {
    labelKey: 'pricing.feature_books',
    free: { kind: 'text', key: 'pricing.free_books' },
    pro: { kind: 'text', key: 'pricing.pro_books' },
  },
  {
    labelKey: 'pricing.feature_images',
    free: { kind: 'text', key: 'pricing.free_images' },
    pro: { kind: 'text', key: 'pricing.pro_images' },
  },
  {
    labelKey: 'pricing.feature_ai_explanations',
    free: { kind: 'none' },
    pro: { kind: 'check' },
  },
  {
    labelKey: 'pricing.feature_priority_support',
    free: { kind: 'none' },
    pro: { kind: 'check' },
  },
];

const PLANS = [
  {
    nameKey: 'plan.monthly',
    priceKey: 'price.monthly',
    price: 'US$10',
    billingKey: 'plan.monthly_desc',
  },
  {
    nameKey: 'plan.annual',
    priceKey: 'price.annual',
    price: 'US$90',
    billingKey: 'plan.annual_desc',
  },
  {
    nameKey: 'plan.lifetime',
    priceKey: 'price.lifetime',
    price: 'US$169',
    billingKey: 'plan.lifetime_desc',
  },
];

function ComparisonCell({ value }: { value: ComparisonValue }) {
  const t = useT();

  if (value.kind === 'check') {
    return (
      <span className="inline-flex items-center justify-center">
        <Check className="h-4 w-4 text-green-500" aria-label="✓" />
      </span>
    );
  }

  if (value.kind === 'text') {
    return <span className="text-sm text-muted-foreground">{t(value.key)}</span>;
  }

  return (
    <span className="inline-flex items-center justify-center text-muted-foreground">
      <Minus className="h-4 w-4" aria-label="—" />
    </span>
  );
}

export function PricingSection({ refreshed = false }: { refreshed?: boolean }) {
  const t = useT();
  const locale = useLocale();
  const { coupon } = useFeaturedCoupon();

  // The public sale is a featured coupon (SPEC-112). The amounts come from the
  // endpoint, computed with the same arithmetic as checkout.
  const salePct = coupon?.percentOff ?? null;
  const offerTitle = coupon ? couponTitle(coupon, locale) : null;
  const [pair, setPair] = useState<ReturnType<typeof getLastLanguagePair>>(null);
  useEffect(() => { setPair(getLastLanguagePair()); }, []);
  const upgradeHref = pair
    ? `/${pair.l1}/${pair.l2}/go-pro?coupon=${encodeURIComponent(coupon?.code ?? '')}`
    : '/language-select';

  if (refreshed) return (
    <section id="pricing" className="scroll-mt-28 border-t border-border bg-muted/25 px-5 py-12 sm:py-16">
      <div className="mx-auto max-w-[940px]">
        <h2 className="text-center text-2xl font-bold sm:text-3xl">{t('pricing.title')}</h2>
        <p className="mt-3 text-center text-muted-foreground">{t('landing.pricing_intro')}</p>
        {coupon && offerTitle && (
          <div className="mt-6 rounded-xl bg-destructive p-4 text-center text-destructive-foreground">
            <p className="font-bold">{t('msg.sale_banner', { title: offerTitle, pct: salePct ?? 0 })}</p>
            <p className="text-sm">
              {t('msg.sale_use_code', { code: coupon.code })}{' · '}
              {t('msg.sale_offer_ends', { date: formatCouponDate(coupon.expiresAt, locale) })}
            </p>
          </div>
        )}
        <div className="mt-6 grid gap-4 md:grid-cols-[1fr_1.5fr] md:grid-rows-[1fr_auto_auto]">
          <article className="flex min-w-0 flex-col rounded-2xl border border-border bg-card p-5 sm:p-7 md:row-span-3 md:grid md:[grid-template-rows:subgrid]">
            <div>
            <h3 className="text-xl font-semibold">{t('label.free_user')}</h3>
            <div className="my-4 text-4xl font-extrabold tabular-nums" dir="ltr">US$0</div>
            <p className="text-sm text-muted-foreground">{t('pricing.feature_transcripts')}: {t('pricing.free_transcripts')}<br />{t('pricing.feature_word_examples')}: {t('pricing.free_word_examples')}</p>
            </div>
            <Link href="/register" prefetch={false} className="mt-6 inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 py-3 text-center font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring md:mt-0">{t('landing.get_started')}</Link>
            <p className="mt-3 flex items-start gap-2 text-base font-semibold leading-relaxed text-foreground md:mt-0"><Check className="mt-1 h-4 w-4 shrink-0 text-highlight-foreground" aria-hidden="true" /><span>{t('landing.trial_included')}</span></p>
          </article>
          <article className="flex min-w-0 flex-col rounded-2xl border border-primary/45 bg-card p-5 shadow-lg sm:p-7 md:row-span-3 md:grid md:[grid-template-rows:subgrid]">
            <div>
            <h3 className="text-xl font-semibold">{t('label.pro')}</h3>
            <p className="mt-2 font-medium text-muted-foreground">{t('landing.pro_all_languages')}</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {PLANS.map((plan) => {
                const isLifetime = plan.nameKey === 'plan.lifetime';
                const onSale = isLifetime && coupon;
                const regular = onSale ? `US$${formatPriceAmount(onSale.regularCents / 100)}` : plan.price;
                return (
                  <div key={plan.nameKey} className="min-w-0 py-2">
                    <span className="block text-sm font-semibold">{t(plan.nameKey)}</span>
                    <div className="mt-2 text-xl font-bold tabular-nums" dir="ltr">
                      {onSale ? <><span className="block text-sm text-muted-foreground line-through">{regular}</span><span className="text-destructive">US${formatPriceAmount(onSale.finalCents / 100)}</span></> : regular}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t(plan.billingKey)}</p>
                  </div>
                );
              })}
            </div>
            </div>
            <Link href={upgradeHref} prefetch={false} className="mt-6 inline-flex min-h-11 items-center justify-center rounded-lg bg-warm-500 px-4 py-3 text-center font-bold text-black hover:bg-warm-400 focus-visible:ring-2 focus-visible:ring-ring md:mt-0">{t('action.go_pro')}</Link>
            <p className="mt-3 flex items-start gap-2 text-base font-semibold leading-relaxed text-foreground md:mt-0">
              <Check className="mt-1 h-4 w-4 shrink-0 text-highlight-foreground" aria-hidden="true" /><span>{t('landing.money_back_guarantee')}</span>
            </p>
          </article>
        </div>
        <details className="group mt-5">
          <summary className="mx-auto flex min-h-11 w-fit cursor-pointer list-none items-center justify-center gap-2 rounded-md px-4 py-2 text-center font-semibold text-highlight-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            {t('pricing.free_vs_pro')}<ChevronDown className="h-4 w-4 shrink-0 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-border">
                <th scope="col" className="px-3 py-3 text-start">{t('pricing.feature')}</th>
                <th scope="col" className="px-2 py-3">{t('label.free_user')}</th>
                <th scope="col" className="px-2 py-3">{t('label.pro')}</th>
              </tr></thead>
              <tbody>{FEATURE_ROWS.map((row) => <tr key={row.labelKey} className="border-b border-border last:border-b-0">
                <th scope="row" className="px-3 py-3 text-start font-normal">{t(row.labelKey)}</th>
                <td className="px-2 py-3 text-center"><ComparisonCell value={row.free} /></td>
                <td className="px-2 py-3 text-center"><ComparisonCell value={row.pro} /></td>
              </tr>)}</tbody>
            </table>
          </div>
        </details>
      </div>
    </section>
  );

  return (
    <section className="border-t border-border px-4 py-20">
      <div className="mx-auto max-w-4xl">
        <h2 className="mb-12 text-center text-3xl font-bold">{t('pricing.title')}</h2>

        {/* Free vs Pro feature comparison */}
        <h3 className="mb-4 text-center text-xl font-semibold">{t('pricing.free_vs_pro')}</h3>
        <div className="mb-14 overflow-x-auto rounded-2xl border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40">
                <th className="px-4 py-3 text-left font-semibold">{t('pricing.feature')}</th>
                <th className="px-4 py-3 text-center font-semibold">{t('label.free_user')}</th>
                <th className="px-4 py-3 text-center font-semibold">{t('label.pro')}</th>
              </tr>
            </thead>
            <tbody>
              {FEATURE_ROWS.map((row) => (
                <tr key={row.labelKey} className="border-b border-border last:border-b-0">
                  <td className="px-4 py-3">{t(row.labelKey)}</td>
                  <td className="px-4 py-3 text-center">
                    <ComparisonCell value={row.free} />
                  </td>
                  <td className="px-4 py-3 text-center">
                    <ComparisonCell value={row.pro} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Plan pricing comparison */}
        <h3 className="mb-4 text-center text-xl font-semibold">{t('pricing.plans')}</h3>

        {coupon && offerTitle && (
          <div className="mb-4 rounded-xl bg-destructive p-4 text-center text-destructive-foreground">
            <p className="text-base font-bold text-destructive-foreground">
              {t('msg.sale_banner', { title: offerTitle, pct: salePct ?? 0 })}
            </p>
            <p className="mt-1 text-sm text-destructive-foreground/90">
              {t('msg.sale_use_code', { code: coupon.code })}
              {' · '}
              {t('msg.sale_offer_ends', {
                date: formatCouponDate(coupon.expiresAt, locale),
              })}
            </p>
            <Link
              href={upgradeHref}
              className="mt-2 inline-block text-sm font-semibold text-destructive-foreground underline underline-offset-2"
            >
              {t('title.upgrade_to_pro')}
            </Link>
          </div>
        )}

        <div className="overflow-x-auto rounded-2xl border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40">
                <th className="px-4 py-3 text-left font-semibold">{t('label.plan')}</th>
                <th className="px-4 py-3 text-left font-semibold">{t('pricing.price')}</th>
                <th className="px-4 py-3 text-left font-semibold">{t('pricing.billing')}</th>
              </tr>
            </thead>
            <tbody>
              {PLANS.map((plan) => {
                const isLifetime = plan.nameKey === 'plan.lifetime';
                const onSale = isLifetime && !!coupon;
                const regularDisplay = isLifetime && coupon
                  ? `US$${formatPriceAmount(coupon.regularCents / 100)}`
                  : plan.price;
                return (
                  <tr key={plan.nameKey} className="border-b border-border last:border-b-0">
                    <td className="px-4 py-3 font-medium">
                      {t(plan.nameKey)}
                      {onSale && offerTitle && (
                        <span className="ml-2 inline-block rounded-full bg-destructive px-2 py-0.5 text-xs font-bold text-destructive-foreground">
                          {offerTitle}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {onSale && coupon ? (
                        <span className="flex flex-wrap items-baseline gap-2">
                          <span className="text-muted-foreground line-through">
                            {t(plan.priceKey, { price: regularDisplay })}
                          </span>
                          <span className="font-semibold text-destructive">
                            {t(plan.priceKey, {
                              price: `US$${formatPriceAmount(coupon.finalCents / 100)}`,
                            })}
                          </span>
                        </span>
                      ) : (
                        t(plan.priceKey, { price: regularDisplay })
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{t(plan.billingKey)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
