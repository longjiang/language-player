import { lightSemantic, darkSemantic } from './tokens';
import { contrastRatio, hslChannelsToRgb } from './contrast';
import { describe, expect, it } from 'vitest';
import {
  VISUAL_STATE_LABEL_KEYS,
  VISUAL_STATE_PAIRS,
  VISUAL_STATES,
  pairUsesRawColor,
  resolveVisualPair,
  type VisualStatePair,
} from './visual-states';

describe('visual state matrix (SPEC-142)', () => {
  it('has a unique id for every pair', () => {
    const ids = VISUAL_STATE_PAIRS.map((pair) => pair.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has a translation key for every state', () => {
    for (const state of VISUAL_STATES) {
      expect(typeof VISUAL_STATE_LABEL_KEYS[state.id]).toBe('string');
    }
  });

  it('references known states and has both platforms for every state', () => {
    const stateIds = new Set(VISUAL_STATES.map((state) => state.id));
    for (const pair of VISUAL_STATE_PAIRS) {
      expect(stateIds.has(pair.state)).toBe(true);
    }
    for (const state of VISUAL_STATES) {
      const platforms = new Set(
        VISUAL_STATE_PAIRS.filter((pair) => pair.state === state.id).map(
          (pair) => pair.platform,
        ),
      );
      expect(platforms.has('web')).toBe(true);
      expect(platforms.has('mobile')).toBe(true);
    }
  });

  it('shows the same state variants on web and mobile', () => {
    const variantKey = (pair: VisualStatePair) =>
      `${pair.state}:${pair.label.replace(/ \((web|mobile)\)$/, '')}`;
    const web = VISUAL_STATE_PAIRS.filter((pair) => pair.platform === 'web')
      .map(variantKey)
      .sort();
    const mobile = VISUAL_STATE_PAIRS.filter(
      (pair) => pair.platform === 'mobile',
    )
      .map(variantKey)
      .sort();
    expect(mobile).toEqual(web);
  });

  it('resolves every pair in both themes to a finite ratio', () => {
    for (const pair of VISUAL_STATE_PAIRS) {
      for (const theme of ['light', 'dark'] as const) {
        const resolved = resolveVisualPair(pair, theme);
        expect(Number.isFinite(resolved.ratio)).toBe(true);
        expect(resolved.ratio).toBeGreaterThanOrEqual(1);
        expect(resolved.ratio).toBeLessThanOrEqual(21);
        expect(resolved.required).toBeGreaterThan(0);
        expect(resolved.passes).toBe(resolved.ratio >= resolved.required);
      }
    }
  });

  it('passes WCAG AA for every required pair in both themes', () => {
    const failures: string[] = [];
    for (const pair of VISUAL_STATE_PAIRS) {
      for (const theme of ['light', 'dark'] as const) {
        const resolved = resolveVisualPair(pair, theme);
        if (!resolved.passes) {
          failures.push(
            `${pair.id} (${theme}): ${resolved.ratio.toFixed(2)}:1 < ${resolved.required}:1`,
          );
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('flags raw colors, and does not flag token-only pairs', () => {
    const tokenOnly = VISUAL_STATE_PAIRS.find(
      (pair) => pair.state === 'key-term' && pair.platform === 'web',
    )!;
    expect(pairUsesRawColor(tokenOnly)).toBe(false);

    const rawPair: VisualStatePair = {
      id: 'synthetic-raw',
      state: 'saved-word',
      label: 'synthetic',
      platform: 'web',
      textSize: 'normal',
      foreground: { color: { kind: 'token', token: 'foreground' } },
      background: { color: { kind: 'hex', hex: '#fef08a' }, alpha: 0.25 },
      sources: [],
    };
    expect(pairUsesRawColor(rawPair)).toBe(true);
  });

  it('composites a translucent background over the theme surface', () => {
    const pair: VisualStatePair = {
      id: 'synthetic-alpha',
      state: 'saved-word',
      label: 'synthetic',
      platform: 'web',
      textSize: 'normal',
      foreground: { color: { kind: 'hex', hex: '#000000' } },
      background: { color: { kind: 'hex', hex: '#000000' }, alpha: 0.5 },
      surface: { color: { kind: 'token', token: 'background' } },
      sources: [],
    };
    const light = resolveVisualPair(pair, 'light');
    expect(light.background).toEqual(hslChannelsToRgb(lightSemantic.background).map(value => value / 2));
    // The dark surface produces a different effective background.
    const dark = resolveVisualPair(pair, 'dark');
    expect(dark.background).not.toEqual(light.background);
  });
});

it('separates light cards from the page and keeps secondary text legible on both', () => {
  const page = hslChannelsToRgb(lightSemantic.background);
  const card = hslChannelsToRgb(lightSemantic.card);
  expect(contrastRatio(page, card)).toBeGreaterThan(1.12);
  for (const surface of [page, card]) {
    expect(contrastRatio(surface, hslChannelsToRgb(lightSemantic.mutedForeground))).toBeGreaterThanOrEqual(4.5);
  }
});

it('keeps foreground-only marks legible on page, card, muted and saved-word surfaces', () => {
  for (const palette of [lightSemantic, darkSemantic]) {
    for (const surface of [palette.background, palette.card, palette.muted, palette.savedWord]) {
      expect(contrastRatio(hslChannelsToRgb(surface), hslChannelsToRgb(palette.highlightForeground))).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(hslChannelsToRgb(palette.savedWord), hslChannelsToRgb(palette.foreground))).toBeGreaterThanOrEqual(4.5);
  }
});
