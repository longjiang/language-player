import type { Instrumentation } from 'next';
import { logerr } from '@/lib/logger';

/**
 * Server-side error capture.
 *
 * Next 16's dev terminal prints a server render failure as `RangeError: Maximum
 * call stack size exceeded` followed by `at ignore-listed frames` — the frames
 * are hidden behind source-map ignore lists, which is useless when the stack is
 * the only clue. `onRequestError` receives the error before that formatting, so
 * the digest, the route context, the stack and any `cause` chain reach the log.
 *
 * `logerr` on purpose: the web logger defaults to level 2 in development, so an
 * info-level report would be dropped exactly when it is needed, and this is a
 * real error whose backtrace is the diagnosis.
 */
export const onRequestError: Instrumentation.onRequestError = (err, request, context) => {
  const message = err instanceof Error ? err.message : String(err);
  const digest =
    typeof err === 'object' && err !== null && 'digest' in err
      ? String((err as { digest?: unknown }).digest)
      : undefined;

  // non-info-level: a server render failure without its stack is undiagnosable,
  // and the dev default (level 2) would silence an info-level log.
  logerr('server request error', {
    message,
    digest,
    method: request.method,
    path: request.path,
    routerKind: context.routerKind,
    routePath: context.routePath,
    routeType: context.routeType,
    renderSource: context.renderSource,
  });

  if (err instanceof Error && err.stack) {
    // non-info-level: this call *is* the stack trace.
    logerr('server error stack\n' + err.stack);
  }

  const cause = err instanceof Error ? (err as Error & { cause?: unknown }).cause : undefined;
  if (cause instanceof Error && cause.stack) {
    // non-info-level: the wrapped original's stack is what names the recursive frame.
    logerr('server error cause\n' + cause.stack);
  }

  const nested = (err as { errors?: unknown })?.errors;
  if (Array.isArray(nested)) {
    for (const inner of nested) {
      if (inner instanceof Error && inner.stack) {
        // non-info-level: AggregateError members carry the real stacks.
        logerr('server error member\n' + inner.stack);
      }
    }
  }
};
