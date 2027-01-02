import type { ReviewCommand } from './review-bridge';

/** One per verified socket. The receiver already enforces ordered sequence and card revision. */
export function reviewAttention(mark: (pause: boolean) => void) {
  const seen = new Set<string>();
  return ({ request, intent }: Pick<ReviewCommand, 'request' | 'intent'>, accepted: boolean) => {
    if (!accepted || seen.has(request)) return;
    seen.add(request);
    if (intent.kind === 'state' || intent.kind === 'resolve') return;
    mark((intent.kind === 'speak' && intent.part === 'stop') || intent.kind === 'media' && (intent.action === 'pause' || intent.action === 'close'));
  };
}
