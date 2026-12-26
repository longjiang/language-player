import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const clients = [
  ['mobile', '../app/(tabs)/(vocab)/review.tsx'],
  ['web', '../../web/src/app/[l1]/[l2]/review/page.tsx'],
];

describe('Review UI rating interval parity (SPEC-066)', () => {
  for (const [client, path] of clients) {
    it(`${client} formats the same scheduled card it persists rather than rerating for the toast`, () => {
      const source = readFileSync(new URL(path, import.meta.url), 'utf8');
      expect(source).toContain('const updated = fsrs.rate(card.srs, quality);');
      expect(source).toContain('const nextReviewLabel = nextReviewLabelFor(updated);');
      expect(source).toContain('updateCard(l2Code, card.word.id, updated, srsCardMeta);');
      expect(source).toContain('getNextReviewInterval(scheduled.due, scheduled.lastReview)');
      expect(source).not.toContain('nextReviewLabelFor(card, quality)');
    });
  }
});
