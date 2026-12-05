'use client';

import { LanguageSelectFlow } from './language-select-flow';
import { SettingsProvider } from '@/providers/settings-provider';
import { ThemeSync } from '@/components/theme-sync';

/**
 * Onboarding entry (public). Two steps: the language pair, then the level.
 *
 * The width is clamped: the bi-panel picker filled a 2831px monitor edge to
 * edge, which made two columns of short language names read as one wide table.
 */
export default function LanguageSelectPage() {
  return (
    <SettingsProvider>
      <ThemeSync />
      <main className="flex min-h-screen items-center justify-center px-4 py-8">
        <div className="w-full max-w-5xl">
          <LanguageSelectFlow />
        </div>
      </main>
    </SettingsProvider>
  );
}
