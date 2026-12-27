import { describe, expect, it } from 'vitest';
import { createSettingsV2 } from './types';
import { acknowledgesSettings, overlaySettings, settingsChanges } from './settings-fields';

describe('settings fields', () => {
  it('omits implicit language defaults and overlays edits on a stale pull', () => {
    const base = createSettingsV2();
    const next = createSettingsV2('es');
    expect(settingsChanges(next, base)).toEqual([]);
    next.l2.es!.speech.readerVoiceId = null;
    next.review.dailyNewLimit = 200;
    const changes = settingsChanges(next, base);
    expect(changes).toHaveLength(2);
    const remote = createSettingsV2('fr');
    remote.tokenizedText.quickGloss = false;
    const result = overlaySettings(remote, changes);
    expect(result.l2.es!.speech.readerVoiceId).toBeNull();
    expect(result.l2.fr).toBeDefined();
    expect(result.tokenizedText.quickGloss).toBe(false);
    expect(result.review.dailyNewLimit).toBe(200);
    expect(acknowledgesSettings({ settings_v2: remote, outcomes: [] }, changes)).toBe(false);
    expect(acknowledgesSettings({ settings_v2: remote, outcomes: changes.map(c => ({ ...c, status: 'conflict' })) }, changes)).toBe(true);
  });
});
