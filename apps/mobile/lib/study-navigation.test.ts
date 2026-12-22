import { beforeEach, describe, expect, it, vi } from 'vitest';
const { push, openURL } = vi.hoisted(() => ({ push: vi.fn(), openURL: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-router', () => ({ router: { push } }));
vi.mock('react-native', () => ({ Linking: { openURL } }));
import { navigateStudyHref } from './study-navigation';

describe('mobile navigation destinations', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  it('opens the public Where to study page in the browser', () => {
    navigateStudyHref('https://languageplayer.io/get-apps');
    expect(openURL).toHaveBeenCalledWith('https://languageplayer.io/get-apps');
    expect(push).not.toHaveBeenCalled();
  });
  it('keeps grammar and other internal links in Expo Router', () => {
    navigateStudyHref('/(tabs)/(vocab)/grammar');
    expect(push).toHaveBeenCalledWith('/(tabs)/(vocab)/grammar');
    expect(openURL).not.toHaveBeenCalled();
  });
});
