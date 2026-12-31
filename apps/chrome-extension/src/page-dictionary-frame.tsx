import type { SavedWordContext } from '@langplayer/shared';
/**
 * Extension-origin modal host for webpage dictionary lookups and side-panel
 * actions. Keeping every modal in this iframe prevents the host page's CSS
 * from changing the Language Player UI.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { DictionaryEntry, LemmatizedToken } from '@langplayer/shared';
import { seedLookupCache, type LookupCacheGroup } from './lookup-cache';
import { useIsLoggedIn } from './use-is-logged-in';
import type { AuthState } from './auth';
import { AccountModal } from './components/AccountModal';
import { AboutModal } from './components/AboutModal';
import DictionaryModal from './components/DictionaryModal';
import { HelpModal, type HelpTopic } from './components/HelpModal';
import { LanguagePicker } from './components/LanguagePicker';
import { ProBanner } from './components/ProBanner';
import { SavedWordsProvider } from './components/SavedWordsProvider';
import { SettingsModal } from './components/SettingsModal';
import { LoginDialog } from './components/UserMenu';
import { useSubscription } from './use-subscription';
import { API_BASE } from './api-config';
import { apiFetch } from './api-fetch';
import { Dialog } from './components/ui/dialog';
import { Markdown } from './components/Markdown';
import { log, logerr, logwarn, setLocale, t } from './i18n';
import { bootstrapSettings } from './settings-v2';

/** SPEC-135 regression guard: a render crash inside the modal used to leave
 *  the full-screen dictionary iframe mounted and swallow every page click. */
class ModalErrorBoundary extends React.Component<
  { onError: () => void; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }
  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    logerr('[LP Extension] modal render crashed — closing the modal', error, info?.componentStack);
    this.props.onError();
  }
  render(): React.ReactNode {
    return this.state.hasError ? null : this.props.children;
  }
}

const MESSAGE_SOURCE = 'language-player-page-dictionary';
type Theme = 'light' | 'dark' | 'system';

interface PageDictionaryLookup {
  token: LemmatizedToken;
  /** Full source block text (for the translation panel sentence alignment). */
  blockText: string;
  /** Immediate sentence containing the token — the saved-word context. */
  contextText?: string;
  /** Index of the sentence containing the token within the block (0-based). */
  sentenceIndex?: number;
  blockId?: string | null;
  href?: string | null;
  l1Code?: string;
  l2Code?: string;
  pageUrl?: string;
  /** Host page title — used as the saved-word `textTitle`. */
  pageTitle?: string;
  /** Entries the page tokenizer already batch-fetched (its module cache is a
   *  different JS context from this iframe). Seeded before render so the cards
   *  paint instantly instead of paying a cold /dictionary/lookup. */
  cachedEntries?: LookupCacheGroup[];
  cachedL1Entries?: DictionaryEntry[];
}

interface LineExplanationRequest {
  cue: { text: string; start: number; end: number };
  l1Code: string;
  l2Code: string;
}

type ModalPayload =
  | { kind: 'language'; l1Code: string; l2Code: string }
  | { kind: 'settings'; l2Code: string }
  | { kind: 'help'; topic?: HelpTopic }
  | { kind: 'about' }
  | { kind: 'login' }
  | { kind: 'dictionary'; token: LemmatizedToken; l1Code: string; l2Code: string; contextText?: string; cueStartTime?: number; cueEndTime?: number; videoContext?: boolean; videoTitle?: string; pageUrl?: string; pageTitle?: string; cachedEntries?: LookupCacheGroup[]; cachedL1Entries?: DictionaryEntry[] }
  | { kind: 'line-explanation'; request: LineExplanationRequest }
  | { kind: 'account'; auth: AuthState; l1Code: string; l2Code: string };

function postToParent(message: unknown) {
  window.parent.postMessage({ source: MESSAGE_SOURCE, ...message as object }, '*');
}

function postModalEvent(event: unknown) {
  postToParent({ action: 'page-modal-event', event });
}

function applyTheme(theme: Theme) {
  const isDark = theme === 'dark'
    || (theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', isDark);
  document.documentElement.dataset.theme = theme;
}

function DictionarySurface({ lookup, modal, onClose, onRequireLogin }: {
  lookup?: PageDictionaryLookup;
  modal?: Extract<ModalPayload, { kind: 'dictionary' }>;
  onClose: () => void;
  onRequireLogin?: () => void;
}) {
  const { isPro, loading: subLoading } = useSubscription();
  const baseToken = modal?.token || lookup?.token || null;
  // SPEC-135 EXT-30: boot the shared SettingsV2 so the card/preview use the
  // synced settings, not stale flat keys.
  React.useEffect(() => { void bootstrapSettings(); }, []);
  const l1Code = modal?.l1Code || lookup?.l1Code || 'en';
  const l2Code = modal?.l2Code || lookup?.l2Code || 'en';

  // SPEC-135 EXT-25: a backticked L2 span in an AI reply opens that word's
  // dictionary entry as a stacked lookup (web behavior); Back returns.
  const [tokenStack, setTokenStack] = useState<{ token: LemmatizedToken; snippet: string; capturedContext?: SavedWordContext }[]>([]);
  const baseKey = baseToken
    ? `${baseToken.text}\u0000${modal?.contextText || lookup?.contextText || lookup?.blockText || ''}`
    : '';
  useEffect(() => { setTokenStack([]); }, [baseKey, modal?.pageUrl, lookup?.pageUrl, modal?.cueStartTime]);
  const stacked = tokenStack[tokenStack.length - 1];
  const token = stacked?.token ?? baseToken;
  const handleLookupWord = useCallback(async (word: string, snippet: string, capturedContext?: SavedWordContext) => {
    const text = word.trim();
    if (!text) return;
    try {
      const res = await apiFetch(`${API_BASE}/lemmatize-normalized/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texts: [text], l2: (l2Code.split('-')[0] || l2Code) }),
      });
      let next: LemmatizedToken | null = null;
      if (res.ok) {
        const data = await res.json();
        const tokens = (data.results?.[0] ?? []) as LemmatizedToken[];
        const matched = tokens.find((candidate) => candidate.text === text);
        // A single surface form lemmatizes to itself (plus analysis tokens), so
        // an exact match is the normal path. The first-token fallback only
        // covers tokenizer reshaping — log it, because it was silently hiding a
        // whole-sentence lookup that opened the sentence's first word.
        if (!matched) {
          log('[LP Extension] stacked lookup: no token equals the click, using the first', {
            word: text,
            picked: tokens[0]?.text,
            tokens: tokens.map((candidate) => candidate.text),
          });
        }
        next = matched ?? tokens[0] ?? null;
      }
      if (!next) next = { text, lemmas: [{ lemma: text }] } as LemmatizedToken;
      log('[LP Extension] stacked dictionary lookup', { word: text, lemmas: next.lemmas.length });
      setTokenStack((current) => [...current, { token: next!, snippet: snippet || text, capturedContext }]);
    } catch (err) {
      logwarn('[LP Extension] stacked dictionary lookup failed', err);
    }
  }, [l2Code]);
  const handleBack = tokenStack.length > 0
    ? () => setTokenStack((current) => current.slice(0, -1))
    : undefined;

  return (
    <SavedWordsProvider l2Code={l2Code}>
      <ModalErrorBoundary onError={onClose}>
      <DictionaryModal
        token={token}
        l1Code={l1Code}
        l2Code={l2Code}
        contextText={stacked ? stacked.snippet : (modal?.contextText || lookup?.contextText || lookup?.blockText)}
        generatedContext={!!stacked && !stacked.capturedContext}
        capturedContext={stacked?.capturedContext}
        videoContext={!stacked && modal?.videoContext}
        cueStartTime={stacked ? undefined : modal?.cueStartTime}
        cueEndTime={stacked ? undefined : modal?.cueEndTime}
        videoTitle={stacked ? undefined : modal?.videoTitle}
        pageUrl={stacked ? undefined : (modal?.pageUrl || lookup?.pageUrl)}
        pageTitle={stacked ? undefined : (modal?.pageTitle || lookup?.pageTitle)}
        linkUrl={stacked ? undefined : lookup?.href}
        onFollowLink={(href) => postToParent({ action: 'follow-link', href })}
        isPro={isPro}
        subLoading={subLoading}
        onClose={onClose}
        onRequireLogin={onRequireLogin}
        onLookupWord={handleLookupWord}
        onBack={handleBack}
      />
      </ModalErrorBoundary>
    </SavedWordsProvider>
  );
}

function LineExplanationSurface({ modal, onClose, onRequireLogin }: { modal: Extract<ModalPayload, { kind: 'line-explanation' }>; onClose: () => void; onRequireLogin?: () => void }) {
  const { isPro, loading: subLoading } = useSubscription();
  const { isLoggedIn, loading: authLoading } = useIsLoggedIn();
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isPro) return;
    let cancelled = false;
    const { cue, l1Code, l2Code } = modal.request;
    const prompt = `Provide a clear breakdown of the following ${l2Code} text. Include:
1. Its overall meaning in ${l1Code.toUpperCase()}
2. A phrase-by-phrase breakdown explaining how the text is constructed

Text: ${cue.text}`;
    setLoading(true);
    setText(null);
    setError(null);
    apiFetch(`${API_BASE}/chatgpt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
    }).then(async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data: any = await response.json();
      if (!cancelled) setText(data.response || data.text || data.result || JSON.stringify(data));
    }).catch((err: any) => {
      if (!cancelled) {
        logwarn('Line explanation failed', { message: err?.message, l1Code, l2Code });
        setError(err?.message || t('failedToLoadSubtitles'));
      }
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [isPro, modal]);

  return (
    <Dialog open title={t('explainTitle')} closeLabel={t('close')} onOpenChange={(open) => { if (!open) onClose(); }} className="lpv-line-explanation-dialog">
      {subLoading && <div className="lpv-explain-loading"><span className="lpv-spinner" /> {t('aiThinking')}</div>}
      {!subLoading && !isPro && (
        <ProBanner
          reason={t('aiProFeature')}
          l1Code={modal.request.l1Code}
          l2Code={modal.request.l2Code}
          isLoggedIn={isLoggedIn}
          authLoading={authLoading}
          onLogin={onRequireLogin}
        />
      )}
      {loading && <div className="lpv-explain-loading"><span className="lpv-spinner" /> {t('aiThinking')}</div>}
      {error && <div className="lpv-explain-error">{error}</div>}
      {text && <div className="lpv-explain-section" style={{ borderBottom: 'none' }}><Markdown text={text} /></div>}
    </Dialog>
  );
}

function PageDictionaryFrame() {
  const [lookup, setLookup] = useState<PageDictionaryLookup | null>(null);
  const [modal, setModal] = useState<ModalPayload | null>(null);
  // Preserve the surface (dictionary modal or page lookup) that was showing
  // when the user tapped Save while logged out, so a successful login returns
  // them to it instead of dropping the lookup.
  const prevSurfaceRef = useRef<{ modal: ModalPayload | null; lookup: PageDictionaryLookup | null }>({ modal: null, lookup: null });
  // Bump on locale load so the modal re-renders with the user's L1 strings
  // instead of falling back to chrome.i18n (browser UI language) — the same
  // mechanism the native side panel uses (see src/sidepanel.tsx).
  const [, setLocaleVersion] = useState(0);

  // Load the user's selected interface language (L1) into the runtime i18n
  // cache. Without this, t() falls back to chrome.i18n.getMessage(), which
  // resolves against the browser UI language and shows the wrong language in
  // the popup. Mirror the side panel: resolve on init and re-apply whenever
  // the stored L1 changes.
  useEffect(() => {
    (async () => {
      const { l1Language } = await chrome.storage.local.get(['l1Language']);
      await setLocale(l1Language || 'en');
      setLocaleVersion((v) => v + 1);
    })();
    const onChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      area: string,
    ) => {
      if (area !== 'local' || !changes.l1Language) return;
      setLocale(changes.l1Language.newValue || 'en').then(() => {
        setLocaleVersion((v) => v + 1);
      });
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);

  // Keep the iframe theme in sync with the extension's display theme. Without
  // this the modal defaults to light, so a word lookup on a dark page renders
  // a light card — it looks jarring and "not styled". Resolve the saved theme
  // on init and re-apply whenever it changes (side panel / Settings).
  useEffect(() => {
    chrome.storage.local.get(['theme'], (res) => {
      applyTheme((res?.theme === 'light' || res?.theme === 'dark') ? res.theme : 'system');
    });
    const onChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      area: string,
    ) => {
      if (area !== 'local' || !changes.theme) return;
      const next = changes.theme.newValue;
      applyTheme((next === 'light' || next === 'dark') ? next : 'system');
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      if (!event.data || event.data.source !== MESSAGE_SOURCE) return;
      if (event.data.action === 'close') {
        setLookup(null);
        setModal(null);
        return;
      }
      if (event.data.action === 'open' && event.data.lookup?.token) {
        const next = event.data.lookup as PageDictionaryLookup;
        // The payload carries the producer's already-fetched entries; seed this
        // iframe's own module cache before rendering so DictionaryCard's
        // cache-first path hits (web parity: instant cards, then the async
        // L1-definition swap when l1 ≠ en).
        const seeded = seedLookupCache(next);
        log('[FRAME] page lookup: seeded cache', { groups: seeded.groups, entries: seeded.entries, l1Entries: seeded.l1Entries });
        setModal(null);
        setLookup(next);
        return;
      }
      if (event.data.action === 'open-modal' && event.data.modal?.kind) {
        const next = event.data.modal as ModalPayload;
        if (next.kind === 'dictionary') {
          const seeded = seedLookupCache(next);
          log('[FRAME] video lookup: seeded cache', { groups: seeded.groups, entries: seeded.entries, l1Entries: seeded.l1Entries });
        }
        setLookup(null);
        setModal(next);
        if (event.data.theme) applyTheme(event.data.theme as Theme);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const close = () => {
    setLookup(null);
    setModal(null);
    postModalEvent({ action: 'close' });
  };

  // Save → login prompt: stash the active dictionary surface so a successful
  // login restores it (web parity — a save needs an account, and the learner
  // shouldn't have to re-locate the word after signing in).
  const openLoginFromDictionary = useCallback(() => {
    prevSurfaceRef.current = { modal, lookup };
    setLookup(null);
    setModal({ kind: 'login' });
  }, [modal, lookup]);

  const modalContent = modal?.kind === 'dictionary'
    ? <DictionarySurface modal={modal} onClose={close} onRequireLogin={openLoginFromDictionary} />
    : modal?.kind === 'line-explanation'
      ? <LineExplanationSurface modal={modal} onClose={close} onRequireLogin={openLoginFromDictionary} />
      : modal?.kind === 'language'
        ? <LanguagePicker open l1Code={modal.l1Code} l2Code={modal.l2Code} onOpenChange={(open) => { if (!open) close(); }} onConfirm={(l1Code, l2Code, traditional, traditionalEdited) => { postModalEvent({ action: 'languageConfirm', l1Code, l2Code, traditional, traditionalEdited }); setModal(null); }} />
        : modal?.kind === 'settings'
          ? <SettingsModal open l2Code={modal.l2Code} onOpenChange={(open) => { if (!open) close(); }} onThemeChange={(theme) => { applyTheme(theme); postModalEvent({ action: 'themeChange', theme }); }} />
          : modal?.kind === 'help'
            ? <HelpModal key={modal.topic} open initialTopic={modal.topic} onOpenChange={(open) => { if (!open) close(); }} />
            : modal?.kind === 'about'
              ? <AboutModal open onOpenChange={(open) => { if (!open) close(); }} />
              : modal?.kind === 'login'
                ? <LoginDialog open onOpenChange={(open) => { if (!open) close(); }} onLoggedIn={() => {
                    postModalEvent({ action: 'loggedIn' });
                    // Restore the dictionary surface the save tap came from.
                    const prev = prevSurfaceRef.current;
                    prevSurfaceRef.current = { modal: null, lookup: null };
                    setModal(prev.modal);
                    setLookup(prev.lookup);
                  }} />
                : modal?.kind === 'account'
                  ? <AccountModal open auth={modal.auth} l1Code={modal.l1Code} l2Code={modal.l2Code} onOpenChange={(open) => { if (!open) close(); }} onLoggedOut={() => { postModalEvent({ action: 'loggedOut' }); setModal(null); }} />
                  : null;

  return <div id="lpv-page-dictionary-frame-root">{modalContent || (lookup && <DictionarySurface lookup={lookup} onClose={close} onRequireLogin={openLoginFromDictionary} />)}</div>;
}

const container = document.getElementById('lpv-page-dictionary-root');
if (container) createRoot(container).render(<PageDictionaryFrame />);
