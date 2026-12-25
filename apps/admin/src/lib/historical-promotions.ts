/** Historical public lifetime campaigns from ARCH-015. Offers, not attributed revenue.
 * Date bands use advertised/configured dates; Black Friday 2026 uses the observed
 * redemption interval because the exact unfeature time is unknown. Keep in sync
 * with the canonical ARCH-015 promotion calendar; never infer an unrecorded sale.
 */
export interface HistoricalPromotion {
  name: string;
  start: string;
  end: string;
  discount: number;
  offer: string;
  documentedPeriod: string;
  observed: string;
  evidence: string;
  uncertain: boolean;
}
export const HISTORICAL_PROMOTIONS: HistoricalPromotion[] = [
  {
    "name": "Fall 2022",
    "start": "2022-08-24",
    "end": "2022-08-28",
    "discount": 50,
    "offer": "$44.50 / ¥299",
    "documentedPeriod": "Aug 24–28 (off Aug 29)",
    "observed": "39 / 27",
    "evidence": "Classic 66e42e93, 58d475ad; Stripe USD price object created Aug 25; CNY observed.",
    "uncertain": true
  },
  {
    "name": "Black Friday 2022",
    "start": "2022-11-24",
    "end": "2022-11-29",
    "discount": 30,
    "offer": "PayPal US$62.30; Stripe C$62.30 / ¥418",
    "documentedPeriod": "Nov 24–29 (off Dec 3)",
    "observed": "23 / 29 (through Dec 2)",
    "evidence": "Classic f4a25ef0, 9afb7ce0; live Stripe price price_1M7c8BG5EbMGvOafC1NmkFYf is CAD, not USD; 22 CAD + 1 CNY captures.",
    "uncertain": true
  },
  {
    "name": "Valentine's Day 2023",
    "start": "2023-02-11",
    "end": "2023-02-14",
    "discount": 50,
    "offer": "$44.50 / ¥299",
    "documentedPeriod": "Feb 11–14 (off Feb 14)",
    "observed": "17 / 18",
    "evidence": "Classic 244cd479, e1779aff; actual time of switch not known.",
    "uncertain": true
  },
  {
    "name": "Summer 2023",
    "start": "2023-06-27",
    "end": "2023-07-05",
    "discount": 30,
    "offer": "$83 / ¥559",
    "documentedPeriod": "Jun 27–Jul 5 (off Jul 6)",
    "observed": "26 / 16",
    "evidence": "3b7f5b7d, f982ce16 month correction, 8f820523; live Stripe objects created Jun 28.",
    "uncertain": true
  },
  {
    "name": "Back to School 2023",
    "start": "2023-08-28",
    "end": "2023-09-03",
    "discount": 30,
    "offer": "$83 / ¥559",
    "documentedPeriod": "Aug 28–Sep 3 (off Sep 4; beta re-enabled Sep 4, off Sep 7)",
    "observed": "15 / 16",
    "evidence": "0e351a14, 14a0d054, fd66e4a5, 2d4b6e10; additional four USD $83 captures Sep 4–7; separate extension evidence, not another public campaign.",
    "uncertain": true
  },
  {
    "name": "Black Friday 2023",
    "start": "2023-11-22",
    "end": "2023-11-28",
    "discount": 30,
    "offer": "$83 / ¥559",
    "documentedPeriod": "Nov 22–28 (off Nov 29)",
    "observed": "43 / 33",
    "evidence": "cec310b6, e1ba5af8.",
    "uncertain": true
  },
  {
    "name": "Year End 2023",
    "start": "2023-12-23",
    "end": "2024-01-01",
    "discount": 30,
    "offer": "$83 / ¥559",
    "documentedPeriod": "Dec 23–Jan 1 2024 (off Jan 5)",
    "observed": "20 / 13 (through Jan 4)",
    "evidence": "02a7da75, 2d57979b; USD sale captures continued after advertised Jan 1.",
    "uncertain": true
  },
  {
    "name": "Summer 2024",
    "start": "2024-05-14",
    "end": "2024-05-21",
    "discount": 30,
    "offer": "$83 / ¥559",
    "documentedPeriod": "May 14–21 (off May 22)",
    "observed": "30 / 18",
    "evidence": "94f15d6f, 6e69453e; legacy $119 base.",
    "uncertain": true
  },
  {
    "name": "Dragon Boat 2024",
    "start": "2024-06-10",
    "end": "2024-06-12",
    "discount": 20,
    "offer": "$103 / ¥726",
    "documentedPeriod": "Jun 10–12",
    "observed": "7 / 1",
    "evidence": "2bed3597, backend 75658b8/d886f13; $129 base.",
    "uncertain": false
  },
  {
    "name": "Vacation 2024",
    "start": "2024-07-15",
    "end": "2024-07-21",
    "discount": 25,
    "offer": "$127 / ¥920",
    "documentedPeriod": "Jul 15–21",
    "observed": "5 / 3",
    "evidence": "d089af28, backend ad83468; $169 base.",
    "uncertain": false
  },
  {
    "name": "Back to School 2024",
    "start": "2024-08-24",
    "end": "2024-08-31",
    "discount": 45,
    "offer": "$93 / ¥675",
    "documentedPeriod": "Aug 24–31",
    "observed": "33 / 12",
    "evidence": "997df57f + 7bcde63f actual start override, b4202ee1, backend e15b4d4.",
    "uncertain": false
  },
  {
    "name": "Mid-Autumn 2024",
    "start": "2024-09-17",
    "end": "2024-09-20",
    "discount": 35,
    "offer": "$110 / ¥798",
    "documentedPeriod": "Sep 17–20",
    "observed": "5 / 7",
    "evidence": "e9eddd21 committed Sep 18, backend 328a3c2; provider prices created Sep 13.",
    "uncertain": true
  },
  {
    "name": "Chongyang 2024",
    "start": "2024-10-11",
    "end": "2024-10-14",
    "discount": 35,
    "offer": "$110 / ¥798",
    "documentedPeriod": "Oct 11–14",
    "observed": "12 / 0",
    "evidence": "e7f54ecd, same backend price rows.",
    "uncertain": false
  },
  {
    "name": "Black Friday 2024",
    "start": "2024-11-24",
    "end": "2024-12-03",
    "discount": 50,
    "offer": "$84.50 / ¥608",
    "documentedPeriod": "Nov 24–Dec 3",
    "observed": "51 / 38",
    "evidence": "5b06c813, backend a9d8be2.",
    "uncertain": false
  },
  {
    "name": "New Year 2025",
    "start": "2025-01-01",
    "end": "2025-01-05",
    "discount": 50,
    "offer": "$84.50 / ¥608",
    "documentedPeriod": "Jan 1–5",
    "observed": "19 / 10",
    "evidence": "d07ee377; reused Black Friday prices.",
    "uncertain": false
  },
  {
    "name": "Chinese New Year 2025",
    "start": "2025-01-25",
    "end": "2025-01-31",
    "discount": 50,
    "offer": "$84.50 / ¥608",
    "documentedPeriod": "Jan 25–31",
    "observed": "24 / 7",
    "evidence": "16f28203.",
    "uncertain": false
  },
  {
    "name": "Spring 2025",
    "start": "2025-04-15",
    "end": "2025-04-20",
    "discount": 50,
    "offer": "$84.50 / ¥608",
    "documentedPeriod": "Apr 15–20",
    "observed": "29 / 22",
    "evidence": "6f8664e0.",
    "uncertain": false
  },
  {
    "name": "Back to School 2025",
    "start": "2025-08-25",
    "end": "2025-08-31",
    "discount": 50,
    "offer": "$84.50 / ¥608",
    "documentedPeriod": "Aug 25–31",
    "observed": "27 / 15",
    "evidence": "df914028 executable Aug 25, stale comment ignored.",
    "uncertain": false
  },
  {
    "name": "Mid-Autumn 2025",
    "start": "2025-10-01",
    "end": "2025-10-07",
    "discount": 50,
    "offer": "$84.50 / ¥608",
    "documentedPeriod": "Oct 1–7",
    "observed": "23 / 14",
    "evidence": "0d62a0c4.",
    "uncertain": false
  },
  {
    "name": "Singles Day 2025",
    "start": "2025-11-11",
    "end": "2025-11-14",
    "discount": 50,
    "offer": "$84.50 / ¥608",
    "documentedPeriod": "Nov 11–14",
    "observed": "4 / 0",
    "evidence": "0b47d0be.",
    "uncertain": false
  },
  {
    "name": "Black Friday 2025",
    "start": "2025-11-24",
    "end": "2025-12-01",
    "discount": 50,
    "offer": "$84.50 / ¥608",
    "documentedPeriod": "Nov 24–Dec 1",
    "observed": "36 / 18",
    "evidence": "1fe05c79 initially Nov 26, 0bb5c8bc moved start to Nov 24.",
    "uncertain": false
  },
  {
    "name": "Chinese New Year 2026",
    "start": "2026-02-09",
    "end": "2026-02-20",
    "discount": 50,
    "offer": "$84.50 / ¥608",
    "documentedPeriod": "Feb 9–20",
    "observed": "36 / 14",
    "evidence": "4bb10b3f.",
    "uncertain": false
  },
  {
    "name": "Mid-Autumn 2026 (LP3)",
    "start": "2026-09-21",
    "end": "2026-09-27",
    "discount": 50,
    "offer": "$84.50 / ¥608",
    "documentedPeriod": "Sep 21–27, client-local window",
    "observed": "8 / 0",
    "evidence": "LP3 24bcfc826, 13ef78ee4, ADR-0048; commits Sep 22, storefront prices individually managed.",
    "uncertain": false
  },
  {
    "name": "Black Friday 2026 (LP3)",
    "start": "2026-11-25",
    "end": "2026-12-05",
    "discount": 50,
    "offer": "$84.50 USD, no web CNY coupon",
    "documentedPeriod": "Public feature deployed Nov 25; stored coupon expiry Dec 10 10:59 UTC (Pacific/Niue); exact unfeature time not logged",
    "observed": "47 / 0",
    "evidence": "SPEC-112, ADR-0054, e5f57b0ba; live public coupon created Nov 23 22:25 UTC, updated Dec 2 14:41 UTC, currently unfeatured, 47 confirmed redemptions Nov 25 21:04 UTC–Dec 5 05:01 UTC. Coupon creation/expiry do not establish entire featured interval.",
    "uncertain": true
  }
];

export function visiblePromotions(start: string, end: string) {
  return HISTORICAL_PROMOTIONS.filter(promotion => promotion.start <= end && promotion.end >= start);
}
