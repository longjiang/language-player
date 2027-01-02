'use client';

import { DisplaySettings } from '@/components/settings/display-settings';
import { PlaybackSettings } from '@/components/settings/playback-settings';
import { SpeechSettings } from '@/components/settings/speech-settings';
import { ReviewSettings } from '@/components/settings/review-settings';
import { SearchSettings } from '@/components/settings/search-settings';
import { DashboardSettings } from '@/components/settings/dashboard-settings';
import { StudyGrants } from './study-grants';
import { ReviewAgentSettings } from '@/lib/review-bridge';
import type { SettingsCategory } from '@/components/settings/settings-categories';

/**
 * Detail pane of the settings modal (ADR-0042). Each category has exactly one
 * implementation, shared with the deep-link route that renders the same modal.
 */
export function SettingsDetail({ category }: { category: SettingsCategory | null }) {
  switch (category) {
    case 'dashboard':
      return <DashboardSettings />;
    case 'display':
      return <DisplaySettings />;
    case 'playback':
      return <PlaybackSettings />;
    case 'speech':
      return <SpeechSettings />;
    case 'review':
      return <ReviewSettings />;
    case 'agents':
      return <div className="space-y-6 px-6 py-6">
        <ReviewAgentSettings />
        {process.env.NEXT_PUBLIC_MCP_STUDY === '1' && <StudyGrants />}
      </div>;
    case 'search':
      return <SearchSettings />;
    default:
      return null;
  }
}
