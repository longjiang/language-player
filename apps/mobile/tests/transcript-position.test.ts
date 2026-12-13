import { describe, expect, it } from 'vitest';
import { decideAutoScroll } from '@langplayer/shared';
import { transcriptPosition } from '../lib/transcript-position';

describe('mobile transcript positioning', () => {
  const state = {
    activeIndex: 32,
    prevScrolledIndex: 30,
    lastAutoScrollTime: 0,
    userScrolledUntil: 0,
    now: 4000,
    isInitialLoad: false,
  };

  it.each([true, false])('waits for the measured edge with smooth=%s', (smoothScrollEnabled) => {
    const decide = (y: number) =>
      decideAutoScroll({
        ...state,
        smoothScrollEnabled,
        ...transcriptPosition({ y, height: 87 }, 2781.5, 517.5),
      });
    expect(decide(3108).shouldScroll).toBe(false);
    expect(decide(3193).shouldScroll).toBe(true);
    expect(transcriptPosition({ y: 3193, height: 87 }, 2781.5, 517.5).target).toBe(2977.75);
  });

  it('includes wrapped translations and respects both safe-zone boundaries', () => {
    expect(transcriptPosition({ y: 150, height: 400 }, 100, 500).isNearEdge).toBe(false);
    expect(transcriptPosition({ y: 150, height: 401 }, 100, 500).isNearEdge).toBe(true);
    expect(transcriptPosition({ y: 149, height: 80 }, 100, 500).isNearEdge).toBe(true);
    expect(transcriptPosition({ y: 24, height: 80 }, 0, 500).target).toBe(0);
  });

  it('bypasses throttling only at the critical edge during normal playback', () => {
    const decide = (y: number) =>
      decideAutoScroll({
        ...state,
        lastAutoScrollTime: 3900,
        smoothScrollEnabled: true,
        ...transcriptPosition({ y, height: 90 }, 100, 500),
      });
    expect(decide(570).reason).toBe('skip_throttled');
    expect(decide(576).animated).toBe(true);
  });
});
