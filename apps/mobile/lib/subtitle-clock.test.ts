import { describe, expect, it } from 'vitest';
import {
  KARAOKE_PUBLISH_INTERVAL,
  PLAYHEAD_PUBLISH_INTERVAL,
  shouldPublishPlayhead,
} from './subtitle-clock';

describe('watch playhead publication', () => {
  it('publishes the sample that reaches the next cue, within a normal render interval', () => {
    // The 1,476 ms cue delay measured on the iPad: the screen was at 22.47 s
    // and the cue starts at 22.76 s. A sample below the cue stays private, the
    // first sample at or past it must reach React.
    expect(shouldPublishPlayhead(22.47, 22.74, 22.76, true)).toBe(false);
    expect(shouldPublishPlayhead(22.47, 22.76, 22.76, true)).toBe(true);
    expect(shouldPublishPlayhead(22.47, 22.89, 22.76, true)).toBe(true);
  });

  it('keeps the screen at two updates per second between cues at 1x', () => {
    let published = 0;
    const seen: number[] = [];
    for (let i = 1; i <= 16; i++) {
      const time = i / 8;
      if (shouldPublishPlayhead(published, time, 3, true)) {
        seen.push(time);
        published = time;
      }
    }
    expect(seen).toEqual([0.5, 1, 1.5, 2]);
  });

  it('publishes karaoke word progress four times a second instead of eight', () => {
    let published = 0;
    const seen: number[] = [];
    for (let i = 1; i <= 16; i++) {
      const time = i / 8;
      if (shouldPublishPlayhead(published, time, 3, true, KARAOKE_PUBLISH_INTERVAL)) {
        seen.push(time);
        published = time;
      }
    }
    expect(seen).toEqual([0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]);
    expect(KARAOKE_PUBLISH_INTERVAL).toBeLessThan(PLAYHEAD_PUBLISH_INTERVAL);
  });

  it('publishes every sample while paused and after a backwards seek', () => {
    expect(shouldPublishPlayhead(20, 20.05, 21, false)).toBe(true);
    expect(shouldPublishPlayhead(20, 19.95, 21, true)).toBe(true);
    expect(shouldPublishPlayhead(20, 20.5, 21, true)).toBe(true);
  });

  it('publishes after the last cue and without cue data', () => {
    expect(shouldPublishPlayhead(20, 20.1, undefined, true)).toBe(false);
    expect(shouldPublishPlayhead(20, 20.6, undefined, true)).toBe(true);
  });

  it('never publishes twice for a duplicate cue time', () => {
    // Two lines starting at the same second: the second cue is not "ahead" of
    // the published value, so only the interval rule can publish.
    expect(shouldPublishPlayhead(5, 5.1, 5, true)).toBe(false);
    expect(shouldPublishPlayhead(5, 5.5, 5, true)).toBe(true);
  });
});
