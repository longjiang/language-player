// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DocsScreen } from '../components/docs/DocsScreen';

const h = React.createElement;
const state = vi.hoisted(() => ({ path: 'getting-started', isXl: false }));
vi.mock('react-native', () => ({
  View: ({children,className}: any) => h('div', {className}, children),
  Text: ({children}: any) => h('span', {}, children),
  ScrollView: ({children}: any) => h('div', {}, children),
  Keyboard: {dismiss: vi.fn()},
  Linking: {openURL: vi.fn()},
  Alert: {alert: vi.fn()},
}));
vi.mock('@langplayer/shared', async (importOriginal) => {
  const docs = [
    {path:'getting-started',title:'Getting Started',category:'general',content:'# Getting Started\n\nRead your first book.'},
    {path:'no-heading',title:'Fallback title',category:'general',content:'A document without a top heading.'},
  ];
  return {...await importOriginal<typeof import('@langplayer/shared')>(), DOCS:docs, DOCS_BY_LOCALE:{en:docs}};
});
vi.mock('expo-router', () => ({useLocalSearchParams: () => ({path: state.path})}));
vi.mock('@/contexts/LanguageContext', () => ({useLanguage: () => ({l1Lang: {code: 'en'}})}));
vi.mock('@/hooks/use-t', () => ({useT: () => (key: string) => key}));
vi.mock('@/hooks/use-responsive', () => ({useResponsive: () => ({isSm:true,isXl:state.isXl})}));
vi.mock('@/lib/theme-colors', () => ({ICON_MUTED:'gray',ICON_PRIMARY:'purple'}));
vi.mock('@/components/layout/PageContainer', () => ({PageContainer: ({children}: any) => h('div',{},children)}));
vi.mock('@/components/ui/button', () => ({
  Button: ({children,onPress,accessibilityLabel,accessibilityState}: any) => h('button',{
    onClick:onPress,'aria-label':accessibilityLabel,'aria-expanded':accessibilityState?.expanded,
  },children),
  buttonTextClass: () => '',
}));
vi.mock('@/components/ui/pressable', () => ({
  Pressable: ({children,onPress}: any) => h('button',{onClick:onPress},children),
}));
vi.mock('@/components/ui/search-bar', () => ({SearchBar: () => null}));
vi.mock('@/components/docs/AskAiButton', () => ({AskAiButton: () => h('button',{},'action.ask_ai')}));
// Support-form behavior has its own fixtures; the article/TOC harness has no
// native Auth, Expo constants or token transport.
vi.mock('@/components/support/SupportFeedbackForm', () => ({SupportFeedbackForm: () => h('section',{},'support feedback fixture')}));
vi.mock('@/components/docs/DocLabel', () => ({ DocLabel: () => null }));
vi.mock('@/components/MarkdownText', () => ({
  MarkdownText: ({children}: {children: string}) =>
    h('article',{},...children.split('\n').map((line,i) =>
      h(line.startsWith('# ') ? 'h1':'p', {key:i}, line.replace(/^# /,'')))),
}));
vi.mock('lucide-react-native', () => ({
  ArrowUpRight: () => null, BookOpen: () => null, List: () => null,
  Mail: () => null, MessageCircle: () => null, X: () => null,
}));

afterEach(() => { cleanup(); state.path='getting-started';state.isXl=false; });
it('renders only the article H1 and keeps compact TOC beside Ask AI rather than over it', async () => {
  render(h(DocsScreen,{support:true}));
  await waitFor(() => expect(screen.getByRole('heading',{name:'Getting Started'})).toBeTruthy());
  expect(screen.getAllByText('Getting Started')).toHaveLength(1);
  const ask = screen.getByRole('button',{name:'action.ask_ai'});
  const toc = screen.getByRole('button',{name:'docs.table_of_contents'});
  expect(ask.parentElement).toBe(toc.parentElement);
  expect(toc.parentElement?.className).not.toMatch(/absolute/);
  fireEvent.click(toc);
  expect(toc.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(screen.getByRole('button',{name:'action.close'}));
  expect(toc.getAttribute('aria-expanded')).toBe('false');
});
it('retains a fallback title without an H1, and omits the compact TOC trigger on large screens', async () => {
  state.path='no-heading';state.isXl=true;
  render(h(DocsScreen,{support:true}));
  await waitFor(() => expect(screen.getByText('A document without a top heading.')).toBeTruthy());
  // Wide TOC repeats the title intentionally as a navigation link.
  expect(screen.getAllByText('Fallback title')).toHaveLength(2);
  expect(screen.queryByRole('button',{name:'docs.table_of_contents'})).toBeNull();
});
