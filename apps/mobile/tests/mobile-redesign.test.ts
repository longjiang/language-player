// @vitest-environment jsdom
import { createElement as h, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { YouTubeVideo } from '@langplayer/shared';
import SearchScreen from '../app/(tabs)/(media)/search';
import { MediaGridCell, mediaGridInsets } from '../components/ui/media-grid-cell';
import { VideoCard } from '../components/video/VideoCard';

// Run the real screen, field, heading and card logic. Translate the native
// event boundary into DOM events so clicks bubble through nested targets.
const api = vi.hoisted(() => ({
  search: vi.fn(), play: vi.fn(), more: vi.fn(), push: vi.fn(),
}));
type ElementProps = {
  children?: ReactNode;
  className?: string;
  style?: { direction?: string };
  accessibilityRole?: string;
  accessibilityLabel?: string;
  onPress?: () => void;
  disabled?: boolean;
};

vi.mock('react-native', () => {
  const box = ({ children, className, accessibilityRole, style }: ElementProps) =>
    h(accessibilityRole === 'header' ? 'h1' : 'div', { className, dir: style?.direction }, children);
  return {
    View: box, Text: box, ScrollView: box,
    ActivityIndicator: () => null, Image: () => null,
    TextInput: (props: { value: string; onChangeText: (s: string) => void; onSubmitEditing: () => void }) =>
      h('input', {
        value: props.value,
        onChange: e => props.onChangeText(e.currentTarget.value),
        onKeyDown: e => { if (e.key === 'Enter') props.onSubmitEditing(); },
      }),
  };
});
vi.mock('@/components/ui/pressable', () => ({
  Pressable: ({ children, onPress, accessibilityLabel, disabled }: ElementProps) =>
    h('button', { onClick: onPress, 'aria-label': accessibilityLabel, disabled }, children),
}));
vi.mock('lucide-react-native', () => ({
  AlertCircle: () => null, Film: () => null, Tag: () => null, Search: () => null, X: () => null,
}));
vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'dark' }) }));
vi.mock('expo-router', () => ({ useLocalSearchParams: () => ({}), router: { push: api.push } }));
vi.mock('@/contexts/LanguageContext', () => ({
  useLanguage: () => ({ l1Lang: { code: 'ar', direction: 'rtl' }, l2Lang: { code: 'es' } }),
}));
vi.mock('@/contexts/VideoPlayerContext', () => ({ useVideoPlayer: () => ({ playVideo: api.play }) }));
vi.mock('@/hooks/use-difficulty-profile', () => ({ useDifficultyProfile: () => undefined }));
vi.mock('@/hooks/use-responsive', () => ({ useResponsive: () => ({ isSm: false }) }));
vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string, params?: { term?: string; count?: string }) => params?.term ?? params?.count ?? key,
}));
vi.mock('@/lib/e2e', () => ({ e2e: () => ({}) }));
vi.mock('@/lib/errors', () => ({ localizedError: () => 'error' }));
vi.mock('@/lib/video-availability', () => ({ dropUnavailableVideos: async (items: unknown[]) => items }));
vi.mock('@/components/OfflineFeatureNotice', () => ({ OfflineFeatureNotice: () => null }));
vi.mock('@/components/video/VideoGrid', () => ({
  VideoGrid: ({ videos }: { videos: YouTubeVideo[] }) => h('div', {}, videos[0]?.title),
}));
vi.mock('@/components/video/ChannelActionsMenu', () => ({
  ChannelActionsMenu: () => h('button', { onClick: api.more }, 'more'),
}));
vi.mock('@langplayer/utils', () => ({ baseCode: (s: string) => s }));
vi.mock('@langplayer/api-client', () => ({
  useVideos: () => ({ searchByTitle: api.search }),
  apiClient: { get: async () => [{ tag: 'luz' }] },
  createChannelTitleLookup: () => vi.fn(),
}));

const video = { youtube_id: 'abc', title: '日本語' } as YouTubeVideo;
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('mobile discovery (SPEC-160)', () => {
  it.each([1, 2, 3, 4])('reserves a stable first and last row in a %i-column grid', columns => {
    const cell = MediaGridCell({ columns, children: null });
    expect(parseFloat(cell.props.style.width) * columns).toBeCloseTo(100);
    expect(cell.props.style.paddingHorizontal + mediaGridInsets.paddingHorizontal).toEqual(16);
    expect(cell.props.style.paddingHorizontal * 2).toEqual(mediaGridInsets.rowGap);
  });

  it('keeps the submitted term when editing and clearing the draft', async () => {
    api.search.mockResolvedValueOnce([video]);
    render(h(SearchScreen));
    expect(screen.getByRole('heading').className).toContain('text-right');
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: ' viaje ' } });
    fireEvent.click(screen.getByText('action.search'));
    await screen.findByText(video.title!);
    fireEvent.change(input, { target: { value: 'otra' } });
    expect(screen.getByText(/viaje/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('action.clear'));
    expect(screen.getByText(/viaje/)).toBeTruthy();
    expect(api.search).toHaveBeenCalledTimes(1);
    expect(api.search).toHaveBeenCalledWith({ q: 'viaje', l2: 'es', limit: 50 });
  });

  it('keeps the latest results if a slower tag search finishes last', async () => {
    let finish!: (v: YouTubeVideo[]) => void;
    api.search.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce([video]);
    render(h(SearchScreen));
    fireEvent.click(await screen.findByText('#luz'));
    expect(api.search).toHaveBeenCalledWith({ tag: 'luz', l2: 'es', limit: 50 });
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'otra' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByText(video.title!);
    await act(async () => finish([]));
    expect(screen.getByText(/otra/)).toBeTruthy();
    expect(screen.getByText(video.title!)).toBeTruthy();
  });

  it.each(['card', 'list'] as const)('uses interface direction and localized views for the %s', layout => {
    const views = 519838663;
    const { container } = render(h(VideoCard, { layout, video: { ...video, views } }));
    expect(container.firstElementChild?.getAttribute('dir')).toBe('rtl');
    const count = new Intl.NumberFormat('ar', { notation: 'compact', maximumFractionDigits: 1 }).format(views);
    expect(container.textContent).toContain(count);
  });

  it.each(['card', 'list'] as const)('separates %s actions from queue playback', layout => {
    render(h(VideoCard, { layout, video, videos: [video], queueType: 'search' }));
    fireEvent.click(screen.getByText('more'));
    expect(api.more).toHaveBeenCalledOnce();
    expect(api.play).not.toHaveBeenCalled();
    expect(api.push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(video.title!));
    expect(api.play).toHaveBeenCalledWith(video, [video], 'search');
  });
});
