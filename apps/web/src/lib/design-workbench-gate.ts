/**
 * Gate for the Design Workbench (SPEC-142 Decision 1).
 *
 * The Workbench is a developer-only surface: enabled in development/test,
 * disabled in a production build. The route calls `notFound()` and the About
 * link renders only when this is true.
 */
export function isDesignWorkbenchEnabled(
  nodeEnv: string | undefined = process.env.NODE_ENV,
): boolean {
  return nodeEnv !== 'production';
}
