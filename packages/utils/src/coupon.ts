/**
 * Featured-sale coupon helpers shared by web and the extension (SPEC-112,
 * SPEC-134 §3).
 *
 * A sale is a featured coupon served by `GET /coupons/featured` (ADR-0054).
 * The server decides whether one is on and what checkout charges; clients only
 * format that same response, so the sale line inside a Pro banner can never
 * disagree with the amount checkout takes. Pure TypeScript with no React/DOM
 * dependency, so both apps render an identical line.
 */

export interface FeaturedCoupon {
  code: string;
  publicTitle: string;
  publicTitleI18n: Record<string, string>;
  plan: string;
  currency: string;
  discountType: 'percent' | 'amount';
  percentOff: number | null;
  amountOffCents: number | null;
  regularCents: number;
  finalCents: number;
  expiresAt: string;
  expiresTimezone: string;
}

/** The campaign title in the viewer's locale, falling back to English. */
export function couponTitle(coupon: FeaturedCoupon, locale: string): string {
  return coupon.publicTitleI18n?.[locale]?.trim() || coupon.publicTitle;
}

/** Format the coupon's expiry in the viewer's locale. */
export function formatCouponDate(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}
