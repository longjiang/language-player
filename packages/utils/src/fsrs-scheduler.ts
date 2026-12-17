/**
 * FSRS scheduler integration (SPEC-066).
 *
 * Thin wrapper around `ts-fsrs` (v5.4.1, FSRS-6) so web and mobile share one
 * scheduler implementation. Cards are persisted as a fully serialized ts-fsrs
 * `Card` (dates as Unix ms) plus app bookkeeping (`lastReview`, `createdAt`)
 * and deprecated SM-2 fields (`ease`, `interval`, `repetitions`,
 * `nextReview`) that are written for the legacy-client compatibility window
 * (Phase 0 decision) and ignored by new code.
 */

import {
  createEmptyCard,
  fsrs,
  Rating,
  State,
  type Card,
  type CardInput,
  type Grade,
} from 'ts-fsrs';
import type { SrsFields, SrsProgressStore } from '@langplayer/shared';
import { clampDayStartHour, localDayStartMs } from './day-boundary';

/** The four rating buttons, shared by web and mobile. */
export type SrsRating = 'again' | 'hard' | 'good' | 'easy';

/** App-facing card states (mirror ts-fsrs `State`). */
export type SrsCardState = 'new' | 'learning' | 'review' | 'relearning';

/**
 * Fully serialized FSRS card persisted by web/mobile stores. The single type
 * declaration lives in `@langplayer/shared`; this alias keeps the scheduler
 * module's vocabulary explicit.
 */
export type FsrsCard = SrsFields;

/** Versioned SRS store shape produced by the FSRS migration. */
export type FsrsSrsStore = SrsProgressStore;

const DAY_MS = 86_400_000;

/** Single shared scheduler instance; parameters stay at ts-fsrs defaults. */
const scheduler = fsrs({
  request_retention: 0.9,
  maximum_interval: 36500,
  enable_fuzz: false,
  enable_short_term: true,
  learning_steps: ['1m', '10m'],
  relearning_steps: ['10m'],
});

const RATING_TO_GRADE: Record<SrsRating, Grade> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
};

/** Convert a ts-fsrs `Card` (Date fields) into the persisted shape. */
export function serializeFsrsCard(
  card: Card,
  app: { lastReview: number; createdAt: number; prevEase?: number },
): FsrsCard {
  const due = card.due.getTime();
  const intervalDays = Math.max(0, Math.round((due - app.lastReview) / DAY_MS));
  return {
    v: 2,
    state: card.state,
    due,
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    last_review: card.last_review ? card.last_review.getTime() : null,
    lastReview: app.lastReview,
    createdAt: app.createdAt,
    // Deprecated legacy fields (Phase 0 compatibility window).
    ease: typeof app.prevEase === 'number' && app.prevEase >= 1.3 ? app.prevEase : 2.5,
    interval: intervalDays,
    repetitions: card.reps,
    nextReview: due,
  };
}

/** Create a new, due-now FSRS card. */
export function newCard(now: number = Date.now()): FsrsCard {
  const card = createEmptyCard(new Date(now));
  return serializeFsrsCard(card, { lastReview: now, createdAt: now, prevEase: 2.5 });
}

/** Convert the persisted shape back into a ts-fsrs `CardInput`. */
function toFsrsCardInput(card: FsrsCard): CardInput {
  return {
    due: new Date(card.due),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: card.last_review == null ? null : new Date(card.last_review),
  };
}

/** Apply a rating through ts-fsrs and return the next serialized card. */
export function rate(
  card: FsrsCard,
  rating: SrsRating,
  now: number = Date.now(),
): FsrsCard {
  const result = scheduler.next(toFsrsCardInput(card), new Date(now), RATING_TO_GRADE[rating]);
  return serializeFsrsCard(result.card, {
    lastReview: now,
    createdAt: card.createdAt,
    prevEase: card.ease,
  });
}

/** Client-generated id for one interactive rating (backend cap log). */
export function newRatingId(
  userId: string | undefined,
  wordId: string,
  now: number = Date.now(),
): string {
  return `${userId ?? 'anon'}:${wordId}:${now}:${Math.random().toString(36).slice(2, 10)}`;
}

/** Map a legacy SM-2 card (or partial FSRS card) to a full `FsrsCard`. */
export function normalizeFsrsCard(value: unknown): FsrsCard {
  if (!value || typeof value !== 'object') return newCard();
  const raw = value as Record<string, unknown>;

  const hasFsrsState =
    typeof raw.state === 'number' &&
    typeof raw.due === 'number' &&
    typeof raw.stability === 'number';

  if (!hasFsrsState) return normalizeLegacyCard(raw);

  const now = Date.now();
  const due = raw.due as number;
  const lastReview =
    typeof raw.lastReview === 'number'
      ? (raw.lastReview as number)
      : typeof raw.last_review === 'number'
        ? (raw.last_review as number)
        : now;
  const createdAt =
    typeof raw.createdAt === 'number' ? (raw.createdAt as number) : Math.min(lastReview, now);
  const reps = typeof raw.reps === 'number' ? (raw.reps as number) : 0;
  const intervalDays = Math.max(0, Math.round((due - lastReview) / DAY_MS));
  const ratingId = typeof raw.ratingId === 'string' ? (raw.ratingId as string) : undefined;
  const rating = raw.rating === 'again' || raw.rating === 'hard' || raw.rating === 'good' || raw.rating === 'easy'
    ? (raw.rating as SrsRating)
    : undefined;
  const voidRatingId = typeof raw.voidRatingId === 'string' ? (raw.voidRatingId as string) : undefined;

  return {
    v: 2,
    state: raw.state as State,
    due,
    stability: typeof raw.stability === 'number' ? (raw.stability as number) : 1,
    difficulty: typeof raw.difficulty === 'number' ? (raw.difficulty as number) : 5,
    elapsed_days: typeof raw.elapsed_days === 'number' ? (raw.elapsed_days as number) : 0,
    scheduled_days:
      typeof raw.scheduled_days === 'number' ? (raw.scheduled_days as number) : intervalDays,
    learning_steps: typeof raw.learning_steps === 'number' ? (raw.learning_steps as number) : 0,
    reps,
    lapses: typeof raw.lapses === 'number' ? (raw.lapses as number) : 0,
    last_review:
      typeof raw.last_review === 'number'
        ? (raw.last_review as number)
        : typeof raw.lastReview === 'number'
          ? (raw.lastReview as number)
          : null,
    lastReview,
    createdAt,
    ease: typeof raw.ease === 'number' ? (raw.ease as number) : 2.5,
    interval: typeof raw.interval === 'number' ? (raw.interval as number) : intervalDays,
    repetitions: typeof raw.repetitions === 'number' ? (raw.repetitions as number) : reps,
    nextReview: typeof raw.nextReview === 'number' ? (raw.nextReview as number) : due,
    ...(ratingId ? { ratingId } : {}),
    ...(rating ? { rating } : {}),
    ...(voidRatingId ? { voidRatingId } : {}),
  };
}

/** Alias for callers that think in serialize/deserialize terms. */
export const deserializeSrsCard = normalizeFsrsCard;

/**
 * Merge two per-language card records (local vs cloud) with the app LWW rule:
 * newer `lastReview` wins. Both sides are normalized first, so mixed
 * old/new-shape cards can never resurrect malformed state.
 */
export function mergeSrsCards(
  local: Record<string, unknown>,
  cloud: Record<string, unknown>,
): Record<string, SrsFields> {
  const merged: Record<string, SrsFields> = {};
  for (const [id, raw] of Object.entries(local)) {
    merged[id] = normalizeFsrsCard(raw);
  }
  for (const [id, raw] of Object.entries(cloud)) {
    const cloudCard = normalizeFsrsCard(raw);
    const localCard = merged[id];
    const cloudNewer = !localCard || cloudCard.lastReview > localCard.lastReview;
    // A reviewed cloud card must never lose to a locally auto-created "new"
    // card, even when the local card's `lastReview` is newer (SPEC-066).
    const cloudReviewedBeatsLocalNew = !!localCard && isNewCard(localCard) && cloudCard.reps > 0;
    // Symmetric guard: a reviewed local card must not be downgraded to a
    // stale cloud "new" card either.
    const localReviewedBeatsCloudNew = !!localCard && localCard.reps > 0 && isNewCard(cloudCard);
    if ((cloudNewer && !localReviewedBeatsCloudNew) || cloudReviewedBeatsLocalNew) {
      merged[id] = cloudCard;
    }
  }
  return merged;
}

/**
 * Reconcile a per-language card record against the authoritative server deck.
 *
 * `mergeSrsCards` keeps every local-only card, so a device whose localStorage
 * holds cards the server never persisted (a stuck/cleared pending op, a stale
 * session) ends up with an inflated deck, and the new/again/review header
 * counts diverge between clients (SPEC-066). This drops local-only cards that
 * are neither present on the server deck NOR backed by unsynced local work (a
 * pending/error outbox op for that `l2::wordId`), mirroring the mobile
 * pull-merge reconciliation in SPEC-066 §Storage & sync.
 *
 * When `serverCards` is undefined — a language whose authoritative server deck
 * has not loaded (still hydrating, or offline-only) — the record is returned
 * unchanged so legitimate local work is never dropped before hydration.
 */
export function reconcileCardsToServer(
  localCards: Record<string, SrsFields>,
  serverCards: Record<string, unknown> | undefined,
  isProtected: (id: string) => boolean,
): Record<string, SrsFields> {
  if (!serverCards) return localCards;
  const cleaned: Record<string, SrsFields> = {};
  for (const [id, card] of Object.entries(localCards)) {
    if (serverCards[id] || isProtected(id)) cleaned[id] = card;
  }
  return cleaned;
}

/** Convert a legacy SM-2 card to a seeded FSRS card without resetting `due`. */
function normalizeLegacyCard(raw: Record<string, unknown>): FsrsCard {
  const now = Date.now();
  const createdAt = typeof raw.createdAt === 'number' ? (raw.createdAt as number) : now;
  const lastReview =
    typeof raw.lastReview === 'number' ? (raw.lastReview as number) : createdAt;
  const due =
    typeof raw.nextReview === 'number' ? (raw.nextReview as number) : now;
  const repetitions = typeof raw.repetitions === 'number' ? (raw.repetitions as number) : 0;
  const interval = typeof raw.interval === 'number' ? (raw.interval as number) : 0;
  const graduated = repetitions > 0 || interval > 0;
  const stability = graduated ? Math.max(interval, 1) : 1;

  return {
    v: 2,
    state: graduated ? State.Review : State.New,
    due,
    stability,
    difficulty: 5,
    elapsed_days: 0,
    scheduled_days: graduated ? Math.max(interval, 1) : 0,
    learning_steps: 0,
    reps: repetitions,
    lapses: 0,
    last_review: lastReview,
    lastReview,
    createdAt,
    ease: typeof raw.ease === 'number' ? (raw.ease as number) : 2.5,
    interval,
    repetitions,
    nextReview: due,
  };
}

/** Migrate any stored SRS progress blob (v1/legacy) to the v2 FSRS shape. */
export function migrateSrsStore(value: unknown): FsrsSrsStore {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const rawCards =
    raw.cards && typeof raw.cards === 'object'
      ? (raw.cards as Record<string, Record<string, unknown>>)
      : {};

  const cards: Record<string, Record<string, FsrsCard>> = {};
  for (const [l2, langCards] of Object.entries(rawCards)) {
    if (!langCards || typeof langCards !== 'object') continue;
    cards[l2] = {};
    for (const [wordId, card] of Object.entries(langCards as Record<string, unknown>)) {
      cards[l2][wordId] = normalizeFsrsCard(card);
    }
  }

  return { v: 2, cards };
}

/** Create a new, empty v2 SRS store. */
export function createSrsStore(): SrsProgressStore {
  return { v: 2, cards: {} };
}

/** Safely get the cards record for a given language code. */
export function getLanguageCards<T>(
  store: { cards?: Record<string, Record<string, T>> },
  l2Code: string,
): Record<string, T> {
  return store.cards?.[l2Code] ?? {};
}

/** Check if a card is due at `now`. */
export function isDue(card: FsrsCard, now: number = Date.now()): boolean {
  return card.due <= now;
}

/** Get due card ids, oldest-due first. */
export function getDueCards(
  cards: Record<string, FsrsCard>,
  now: number = Date.now(),
): string[] {
  return Object.entries(cards)
    .filter(([, card]) => isDue(card, now))
    .sort(([, a], [, b]) => a.due - b.due)
    .map(([id]) => id);
}

/** Count due cards in a language deck. */
export function countDueCards(
  cards: Record<string, FsrsCard>,
  now: number = Date.now(),
): number {
  return getDueCards(cards, now).length;
}

/** A card is "new" only while it is still in the unrated blue deck. */
export function isNewCard(card: FsrsCard): boolean {
  return card.state === State.New;
}

/** Human-facing card state for header counts / status dots. */
export function getCardState(card: FsrsCard): SrsCardState {
  switch (card.state) {
    case State.Learning:
      return 'learning';
    case State.Review:
      return 'review';
    case State.Relearning:
      return 'relearning';
    default:
      return 'new';
  }
}

/** Saved-word card review status for the dictionary entry status dot. */
export type SrsReviewStatus = 'new' | 'learning' | 'review' | null;

/**
 * Review status of a saved word's card, shared by the dictionary entry cards
 * (web + mobile). Matches the review page's blue/red/green deck-count
 * indicator: `new` (blue), `learning`/`relearning` (red, "again"), `review`
 * (green). Returns `null` when the word has no SRS card (not added to SRS).
 */
export function getSrsReviewStatus(card: FsrsCard | undefined | null): SrsReviewStatus {
  if (!card) return null;
  const state = getCardState(card);
  if (state === 'new') return 'new';
  if (state === 'learning' || state === 'relearning') return 'learning';
  return 'review';
}

/** Options for Anki-style due-today deck counts. */
export interface DeckCountOptions {
  /** Daily new-card limit; caps the blue count (defaults to no cap). */
  dailyNewLimit?: number;
  /** "Now" used for due checks (defaults to `Date.now()`). */
  now?: number;
  /**
   * Local day-start hour used by `includePendingNew` (defaults to 4).
   * The header passes Settings → Review → dayStartHour.
   */
  dayStartHour?: number;
  /**
   * Count unrated saved words that have no card yet as new cards the review
   * page could mint today, within the remaining daily budget. Used by the
   * header so saving a word shows the blue dot immediately, before the review
   * page's auto-init creates its card (SPEC-066). Defaults to false; the
   * review page counts only persisted cards.
   */
  includePendingNew?: boolean;
}

/**
 * Blue/red/green deck counts with Anki due-today semantics (SPEC-066):
 *
 * - blue = unrated (`state: new`) cards in the deck. The deck is prefilled
 *   with today's new-card budget, so this is the remaining budget: it counts
 *   down as cards are rated and does not refill until the next local day.
 * - red = learning/relearning cards actually due on a step right now.
 * - green = review cards due now (including overdue).
 *
 * Future-dated learning/review cards do not appear until they become due.
 */
export function countDeckStates(
  savedWords: Array<{ id: string }>,
  cards: Record<string, FsrsCard>,
  options: DeckCountOptions = {},
): { newCount: number; againCount: number; reviewCount: number } {
  const {
    dailyNewLimit,
    now = Date.now(),
    dayStartHour = 4,
    includePendingNew = false,
  } = options;
  const limit = typeof dailyNewLimit === 'number' && dailyNewLimit >= 0
    ? Math.floor(dailyNewLimit)
    : null;
  const dayStart = includePendingNew
    ? localDayStartMs(now, clampDayStartHour(dayStartHour))
    : 0;
  let newCount = 0;
  let againCount = 0;
  let reviewCount = 0;
  let pendingNew = 0;
  let introducedToday = 0;
  let olderUnrated = 0;
  for (const sw of savedWords) {
    const card = cards[sw.id];
    if (!card) {
      if (includePendingNew) pendingNew++;
      continue;
    }
    const state = getCardState(card);
    if (state === 'new') {
      newCount++;
    } else if (state === 'learning' || state === 'relearning') {
      if (isDue(card, now)) againCount++;
    } else if (isDue(card, now)) {
      reviewCount++;
    }
    if (includePendingNew) {
      if (card.createdAt >= dayStart) introducedToday++;
      else if (isNewCard(card) || card.lastReview >= dayStart) olderUnrated++;
    }
  }
  if (includePendingNew && pendingNew > 0) {
    const remaining = Math.max(0, (limit ?? Infinity) - introducedToday - olderUnrated);
    newCount += Math.min(pendingNew, remaining);
  }
  if (limit !== null) {
    newCount = Math.min(newCount, limit);
  }
  return { newCount, againCount, reviewCount };
}

/** Short human label for a card's next due time ("0m", "10m", "3d"). */
export function srsDueLabel(card: FsrsCard, now: number = Date.now()): string {
  const diff = card.due - now;
  if (diff <= 0) return '0m';
  const mins = Math.ceil(diff / 60_000);
  if (mins < 60) return `${mins}m`;
  const hours = Math.ceil(mins / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

/** Number of cards introduced (created) for saved words on the current local day. */
export function newCardsIntroducedToday(
  savedWords: Array<{ id: string }>,
  cards: Record<string, FsrsCard>,
  now: number = Date.now(),
  dayStartHour: number = 4,
): number {
  const start = localDayStartMs(now, dayStartHour);
  let count = 0;
  for (const sw of savedWords) {
    const card = cards[sw.id];
    if (card && card.createdAt >= start) count++;
  }
  return count;
}

/**
 * Free tier: how many NEW cards a deck may introduce per local day
 * (ADR-0034 D4, revised 2026-09-16). Reviewing a card that is already in the
 * deck is never limited — this bounds introductions only. Mirrors the
 * backend's `FREE_SRS_DAILY_CAP` (`utils_user_data.py`).
 */
export const FREE_SRS_DAILY_NEW_CARDS = 20;

/**
 * Effective daily new-card limit for a plan.
 *
 * The configured limit (`Settings → Review → new cards per day`, 1–200) is the
 * user's choice; the free tier is bounded by `FREE_SRS_DAILY_NEW_CARDS`, so a
 * free user who previously set a higher limit (a lapsed Pro) — or a client
 * that never applied the gate — can never introduce more new cards per day
 * than the server's free allowance will accept.
 */
export function effectiveDailyNewLimit(configured: number, isPro: boolean): number {
  const limit = Math.max(0, Math.floor(configured));
  return isPro ? limit : Math.min(limit, FREE_SRS_DAILY_NEW_CARDS);
}

/** Breakdown of the local-day new-card budget (SPEC-066). */
export interface NewCardBudget {
  /** Effective daily new-card limit after clamping. */
  cap: number;
  /** Local day-start hour (Anki "next day starts at"; default 4). */
  dayStartHour: number;
  /** Start of the current local day (ms). */
  dayStart: number;
  /** Cards created on the current local day (any state). */
  introducedToday: number;
  /** Cards minted before today that were in the blue deck at the start of
   *  today (still `state: new`, or rated at any point today) — these occupy a
   *  blue slot for the whole day and do not free it when rated. */
  olderUnrated: number;
  /** How many more cards may be introduced today. */
  remaining: number;
}

/**
 * Full local-day new-card budget breakdown (SPEC-066).
 *
 * Cards introduced today plus older cards that were still in the blue deck
 * at the start of today both count toward `limit`. The deck does not refill
 * during a session: once today's budget is exhausted, rating a card must not
 * free a slot for a replacement until the next local day.
 */
export function getNewCardBudget(
  savedWords: Array<{ id: string }>,
  cards: Record<string, FsrsCard>,
  limit: number = 20,
  now: number = Date.now(),
  dayStartHour: number = 4,
): NewCardBudget {
  const cap = Math.max(0, Math.floor(limit));
  const dayStart = localDayStartMs(now, dayStartHour);
  const introducedToday = newCardsIntroducedToday(savedWords, cards, now, dayStartHour);
  const olderUnrated = savedWords.filter((sw) => {
    const card = cards[sw.id];
    if (!card || card.createdAt >= dayStart) return false;
    // This card was minted before today. It occupies a blue slot for the
    // whole day if it was still `state: new` when today began. That is the
    // case when it is still new, or when it has been rated at any point
    // today (lastReview >= dayStart) — once rated today it must keep its
    // slot for the rest of the day, no matter how many more ratings it gets
    // (SPEC-066: the deck does not refill during a session).
    return isNewCard(card) || card.lastReview >= dayStart;
  }).length;
  return {
    cap,
    dayStartHour: clampDayStartHour(dayStartHour),
    dayStart,
    introducedToday,
    olderUnrated,
    remaining: Math.max(0, cap - introducedToday - olderUnrated),
  };
}

/**
 * How many new-card introductions remain for today (Anki/FSRS daily quota).
 */
export function remainingNewCardsToday(
  savedWords: Array<{ id: string }>,
  cards: Record<string, FsrsCard>,
  limit: number = 20,
  now: number = Date.now(),
  dayStartHour: number = 4,
): number {
  return getNewCardBudget(savedWords, cards, limit, now, dayStartHour).remaining;
}

/** Saved words that are candidates for the blue deck (no card or unrated). */
export function getNewCardCandidates<W extends { id: string }>(
  savedWords: W[],
  cards: Record<string, FsrsCard>,
): W[] {
  return savedWords.filter((sw) => {
    const srs = cards[sw.id];
    return !srs || isNewCard(srs);
  });
}

/**
 * Cap on how many unrated words one review-page load resolves levels for
 * (SPEC-066). Without it a large saved-word backlog would turn every load into
 * dozens of `/dictionary/lookup-batch` requests. The newest unrated words are
 * resolved first; words outside the cap are treated as unclassified (they sort
 * after the classified ones, newest-saved first) until they enter the pool as
 * the newer words get rated.
 */
export const NEW_CARD_LEVEL_LOOKUP_LIMIT = 200;

/**
 * Unrated saved words whose level the deck needs, newest-saved first, capped at
 * `limit` so the level lookup stays bounded (SPEC-066 "Level-first new-card
 * ordering").
 */
export function getNewCardLevelCandidates<W extends { id: string; date?: number }>(
  savedWords: W[],
  cards: Record<string, FsrsCard>,
  limit: number = NEW_CARD_LEVEL_LOOKUP_LIMIT,
): W[] {
  return getNewCardCandidates(savedWords, cards)
    .sort((a, b) => (b.date ?? 0) - (a.date ?? 0))
    .slice(0, Math.max(0, Math.floor(limit)));
}

/** Saved words that are candidates for the blue deck (no card or unrated). */
export function countNewCardCandidates(
  savedWords: Array<{ id: string }>,
  cards: Record<string, FsrsCard>,
): number {
  return getNewCardCandidates(savedWords, cards).length;
}

/**
 * Word id → dictionary difficulty level (1 = most frequent … 7 = rarest).
 *
 * Supplied by the callers from their resolved dictionary entries; `null` (or a
 * missing key) means the word is **unclassified** (no frequency data, an LLM
 * entry, or a lookup that has not resolved yet).
 */
export type NewCardLevels = Record<string, number | null | undefined>;

/** A usable 1–7 level from the map, or `null` when the word is unclassified. */
function levelOf(levels: NewCardLevels | undefined, wordId: string): number | null {
  if (!levels) return null;
  const raw = levels[wordId];
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 1 && raw <= 7 ? raw : null;
}

/**
 * New-card ordering (SPEC-066): the most frequent words come first.
 *
 * Classified words sort by ascending level (1 = most frequent before 7 =
 * rarest); words with no level follow the classified ones, preserving the
 * historical newest-saved-first order among themselves; newest-saved is the
 * tie-break inside every group.
 */
function compareNewCardCandidates(
  a: { id: string; date?: number },
  b: { id: string; date?: number },
  levels?: NewCardLevels,
): number {
  const la = levelOf(levels, a.id);
  const lb = levelOf(levels, b.id);
  if (la !== null && lb !== null && la !== lb) return la - lb;
  if ((la !== null) !== (lb !== null)) return la !== null ? -1 : 1;
  return (b.date ?? 0) - (a.date ?? 0);
}

/**
 * Return the blue-card window active for the current limit.
 *
 * Only saved words that actually HAVE an unreviewed `state: new` card are
 * selectable — a word with no card (a creation candidate, not a blue card)
 * must never occupy a window slot, or newer cardless saved words would push
 * the real blue cards out of review selection.
 *
 * Cards outside this window remain persisted as unrated cards. Changing the
 * daily limit is a budget/presentation change, so raising it again can make
 * those cards available without recreating them or issuing DELETE requests.
 *
 * Ordering is level-first (see `compareNewCardCandidates`), so the blue window
 * holds today's most frequent unrated words, not simply the newest ones.
 */
export function getActiveNewCardIds(
  savedWords: Array<{ id: string; date?: number }>,
  cards: Record<string, FsrsCard>,
  limit: number,
  levels?: NewCardLevels,
): string[] {
  const cap = Math.max(0, Math.floor(limit));
  return getNewCardCandidates(savedWords, cards)
    .filter((sw) => {
      const srs = cards[sw.id];
      return !!srs && isNewCard(srs);
    })
    .sort((a, b) => compareNewCardCandidates(a, b, levels))
    .slice(0, cap)
    .map((sw) => sw.id);
}

/**
 * Compute the blue ("new") deck for today: up to `limit` of the most frequent
 * words that have no card yet or an unreviewed `state: new` card, most
 * frequent first (SPEC-066).
 *
 * Without a `levels` map — a language with no frequency data, or a lookup that
 * has not resolved — this degrades to the historical newest-saved-first order.
 * Rated cards (learning/review/relearning) are never displaced.
 *
 * `toRemove` is a soft-deactivation list for persisted blue cards outside the
 * active window (the same window `getActiveNewCardIds()` returns). Callers
 * should use `getActiveNewCardIds()` to exclude them from review rather than
 * deleting them from SRS storage.
 */
export function planNewDeck(
  savedWords: Array<{ id: string; date?: number }>,
  cards: Record<string, FsrsCard>,
  limit: number,
  now: number = Date.now(),
  dayStartHour: number = 4,
  levels?: NewCardLevels,
): { toCreate: string[]; toRemove: string[] } {
  const cap = Math.max(0, Math.floor(limit));
  const remaining = remainingNewCardsToday(savedWords, cards, cap, now, dayStartHour);

  const pool = getNewCardCandidates(savedWords, cards).sort((a, b) =>
    compareNewCardCandidates(a, b, levels),
  );

  const desired = pool.slice(0, cap);
  const active = new Set(getActiveNewCardIds(savedWords, cards, cap, levels));

  return {
    toCreate: desired
      .filter((sw) => !cards[sw.id])
      .slice(0, Math.max(0, remaining))
      .map((sw) => sw.id),
    toRemove: savedWords
      .filter((sw) => {
        const srs = cards[sw.id];
        return !!srs && isNewCard(srs) && !active.has(sw.id);
      })
      .map((sw) => sw.id),
  };
}

/**
 * Session serving order for the review queue.
 *
 * Review/learning/relearning cards keep the documented FSRS order
 * (oldest-due-first). Among **new** cards — which are all due immediately, so
 * their `due` says nothing — the most frequent word is served first (ascending
 * level), with unclassified words after the classified ones and newest-saved
 * as the final tie-break (SPEC-066).
 */
export function compareReviewQueueEntries(
  a: { word: { id: string; date?: number }; srs: FsrsCard },
  b: { word: { id: string; date?: number }; srs: FsrsCard },
  levels?: NewCardLevels,
): number {
  if (isNewCard(a.srs) && isNewCard(b.srs)) {
    const byLevel = compareNewCardCandidates(a.word, b.word, levels);
    if (byLevel !== 0) return byLevel;
  }
  return a.srs.due - b.srs.due;
}

/** SPEC-066: Undo takes priority over queue sorting and the active new-card window. */
export function restoreReviewFront<W extends { id: string }, S>(
  live: { word: W; srs: S }[],
  saved: readonly W[],
  undo: { wordId: string; prevSrs: S },
) {
  const word = saved.find(w => w.id === undo.wordId);
  if (!word) return live;
  return [{ word, srs: undo.prevSrs }, ...live.filter(card => card.word.id !== word.id)];
}
