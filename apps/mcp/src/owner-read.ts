import { ownerSession } from './owner-session';
const { adapter } = ownerSession(process.argv[2]);
const deck = await adapter.deck('es');
console.log(
  JSON.stringify({
    saved: deck.saved,
    existingReviewedCards: deck.existing,
    dueExistingReviewedCards: deck.due.length,
    nextDueAt: deck.nextDueAt,
  }),
);
