import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  test: { environment: 'node', include: ['apps/chrome-extension/tests/**/*.test.{ts,tsx}'] },
  resolve: { alias: {
    '@langplayer/shared': path.resolve(__dirname, '../../packages/shared/src'),
    '@langplayer/utils': path.resolve(__dirname, '../../packages/utils/src'),
  } },
});
