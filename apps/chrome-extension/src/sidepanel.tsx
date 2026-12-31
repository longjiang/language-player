/**
 * Side panel host — renders the Language Player panel inside the native
 * Chrome side panel (chrome.sidePanel API).
 *
 * The video transcript (TranscriptAppInner) and page reader (PagePanel)
 * React UIs previously rendered inside the page DOM via content scripts.
 * They now render here. Content scripts push state through the background
 * (relayed over a runtime port); the host pulls the active tab's current
 * state on open/tab-switch and sends seek / follow-link / toggle commands
 * back to the content script.
 */

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import {useExtensionStudy,extensionStudyDirect,extensionStudyMedia} from './study-time';
import type { AuthState } from './auth';
import { SavedWordsProvider } from './components/SavedWordsProvider';
import { TranscriptAppInner, type DictionaryModalRequest, type LineExplanationRequest, type PageLookupDetail } from './transcript-app';
import { PageTranslationPanel } from './components/PageTranslationPanel';
import { LanguagePicker, LanguageSetupGate } from './components/LanguagePicker';
import { browserSuggestedL1, hasChosenLanguagePair, isSupportedL1 } from './language-pair';
import { HelpModal, type HelpTopic } from './components/HelpModal';
import { UserMenu } from './components/UserMenu';
import { Button } from './components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './components/ui/tabs';
import { t, setLocale, log, logwarn, logerr } from './i18n';
import { languageName } from './language-names';
import { bootstrapSettings, loadSettings, mutateSettings } from './settings-v2';
import { ChevronDown } from './components/Icons';
import { LANGUAGE_PLAYER_URL } from './web-links';

type SidePanelTab = 'subtitles' | 'page-translation';
type Theme = 'light' | 'dark' | 'system';
type SubtitleStatus = 'idle' | 'detecting' | 'ready' | 'empty' | 'error';

type PageModal =
  | { kind: 'language'; l1Code: string; l2Code: string }
  | { kind: 'settings'; l2Code: string }
  | { kind: 'help'; topic: HelpTopic }
  | { kind: 'about' }
  | { kind: 'login' }
  | ({ kind: 'dictionary' } & DictionaryModalRequest)
  | { kind: 'line-explanation'; request: LineExplanationRequest }
  | { kind: 'account'; auth: AuthState; l1Code: string; l2Code: string };

function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  const isDark = theme === 'dark'
    || (theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  root.classList.toggle('dark', isDark);
  root.dataset.theme = theme;
}

interface VideoPanelState {
  mode: 'video';
  cues: Array<{ start: number; end: number; text: string }>;
  activeCueIdx: number;
  l2Code: string;
  l1Code: string;
  videoTitle?: string;
  pageUrl?: string;
  loadingL2?: string;
  subtitleStatus?: SubtitleStatus;
  subtitleError?: string | null;
  localeVersion?: number;
  webUrl?: { url: string; labelKey: string } | null;
  mismatch?: { detected: string; saved: string } | null;
}

interface PagePanelState {
  mode: 'page';
  l1Code: string;
  l2Code: string;
  pageUrl: string;
  lookup?: PageLookupDetail | null;
  pageTranslationStatus?: 'idle' | 'loading' | 'ready' | 'empty' | 'error';
  pageTranslationError?: string | null;
  /** Page-declared language ≠ saved L2 (page reader warning, web parity of
   *  the video-mode mismatch). */
  mismatch?: { detected: string; saved: string } | null;
}

/** Error boundary around the whole side-panel tree. Without it a render crash in
 *  the transcript, page panel, or a modal unmounts the entire React tree and
 *  leaves a blank panel with no recovery. This catches the crash and shows a
 *  friendly error + Retry instead (spec-086 §7/§11 "never blank").
 *
 *  The fallback is self-contained and always visible (inline styles + brand
 *  title + precise error message + a Retry that actually recovers). Retry bumps
 *  an internal key so the crashing subtree is fully REMOUNTED — a plain
 *  setState({error:null}) would just re-render the same deterministic crash and
 *  land right back on the error. Remounting re-runs SidePanelApp's mount effects
 *  (active-tab tracking, mode pull) so a stale tab / dead content script is
 *  recovered on retry. */
class PanelErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null; retryKey: number }
> {
  state: { error: Error | null; retryKey: number } = { error: null, retryKey: 0 };
  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }
  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    logerr('[SIDEPANEL] panel render error', { error: error?.message, stack: info?.componentStack });
  }
  private handleRetry = () => {
    this.setState((prev) => ({ error: null, retryKey: prev.retryKey + 1 }));
  };
  render() {
    if (this.state.error) {
      // Self-contained, always-visible fallback. It renders OUTSIDE the themed
      // `lpv-app-shell`, so theme CSS variables may be unset — inline styles
      // guarantee the error is never an invisible (dark-on-dark) blank panel.
      const message = this.state.error?.message ? String(this.state.error.message) : '';
      logerr('[SIDEPANEL] rendering error fallback', { error: message || this.state.error?.name || t('pageUnavailable'), stack: this.state.error?.stack });
      return (
        <div
          data-theme="dark"
          style={{
            minHeight: '100vh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '12px',
            padding: '24px',
            background: '#111827',
            color: '#e5e7eb',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: '22px', fontWeight: 700, color: '#f9fafb' }}>Language Player</div>
          <p style={{ margin: 0, color: '#9ca3af' }}>{message || this.state.error?.name || t('pageUnavailable')}</p>
          <Button variant="outline" size="sm" onClick={this.handleRetry}>
            {t('retry')}
          </Button>
        </div>
      );
    }
    return <React.Fragment key={this.state.retryKey}>{this.props.children}</React.Fragment>;
  }
}

function SidePanelApp() {
  const [tabId, setTabId] = useState<number | null>(null);
  const [mode, setMode] = useState<'video' | 'page' | null>(null);
  const [videoState, setVideoState] = useState<VideoPanelState | null>(null);
  const [pageState, setPageState] = useState<PagePanelState | null>(null);
  const [lookup, setLookup] = useState<PageLookupDetail | null>(null);
  const [mismatchDismissed, setMismatchDismissed] = useState(false);
  const [localeVersion, setLocaleVersion] = useState(0);
  const [l1Code, setL1Code] = useState('en');
  const [l2Code, setL2Code] = useState('en');
  const [selectedTab, setSelectedTab] = useState<SidePanelTab>('subtitles');
  /** SPEC-135 karaoke visual: playback clock pushed by the content script. */
  const [currentTime, setCurrentTime] = useState(0);

  // SPEC-135 EXT-30: boot the shared SettingsV2 (migrate flat keys once, hydrate
  // the account row, mirror the flat keys every reader consumes).
  useEffect(() => {
    void bootstrapSettings();
  }, []);
  const [theme, setTheme] = useState<Theme>('system');
  const [subtitleRequesting, setSubtitleRequesting] = useState(false);
  const [panelHelp, setPanelHelp] = useState<HelpTopic | null>(null);
  const [languagePickerOpen, setLanguagePickerOpen] = useState(false);
  /** True while we're still resolving the active tab's mode (video/page) so the
   *  panel shows a clear loading state instead of a blank/empty surface. */
  const [panelLoading, setPanelLoading] = useState(true);
  /** Set when the mode never resolves (stale page / no content script) so the
   *  panel degrades to a friendly error + Retry rather than sitting blank. */
  const [panelError, setPanelError] = useState<string | null>(null);
  /** True while the side panel is genuinely open (shown) on the active tab.
   *  Drives the guard that a tab is never claimed for page-translation /
   *  subtitles unless the panel is open on it: on a tab switch the background
   *  closes the panel and posts sidePanelOpenState {open:false}, so the side
   *  panel leaves the next tab alone instead of tokenizing it (the bug where
   *  switching away from a page-translation tab tokenized the next page). */
  const [panelOpen, setPanelOpen] = useState(true);
  /** First-run language setup gate (SPEC-086 §2.4). `null` while storage is
   *  still loading; `true` when no valid L1/L2 pair has ever been chosen, in
   *  which case the tabbed panel is replaced by the setup gate and the tab is
   *  not claimed for subtitle detection or page tokenization. */
  const [needsLanguageSetup, setNeedsLanguageSetup] = useState<boolean | null>(null);
  /** True when the background had to inject this tab's content scripts on
   *  demand (the tab was open before the extension was installed/reloaded).
   *  Drives the "refresh the page" hint when detection still fails — e.g.
   *  Netflix needs its MAIN-world hook at document_start, which cannot be
   *  replayed into a live player. */
  const [injectedOnDemand, setInjectedOnDemand] = useState(false);
  /** True when the tab still runs content scripts from a previous extension
   *  version (or a partial injection): the background deliberately does NOT
   *  inject a second copy, because that duplicated the dictionary bridge and
   *  stacked two modals. The tab needs a reload; the panel says so and stops
   *  polling instead of retrying for ~4 s. */
  const [needsReload, setNeedsReload] = useState(false);
  /** Tabs we already asked the background to inject (one ask per tab). */
  const ensureRequestedTabsRef = useRef<Set<number>>(new Set());
  /** Tabs where we already asserted `panelOpenState {open:true}` directly, for
   *  a page that finished loading after the panel opened (the background's
   *  onOpened assert reached no content script yet). */
  const openStateAssertedTabsRef = useRef<Set<number>>(new Set());
  /** Auto-recovery poll counter (caps the retry loop before showing an error). */
  const panelPollCountRef = useRef(0);
  const pageModalEventRef = useRef<(event: any) => void>(() => {});

  const tabIdRef = useRef<number | null>(null);
  tabIdRef.current = tabId;

  const getActiveTabId = useCallback(async (): Promise<number | null> => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      return tab?.id ?? null;
    } catch {
      return null;
    }
  }, []);

  /** Ask the background whether the panel is currently open and on which tab.
   *  On a tab switch the background resets this synchronously, so returning
   *  `false`/`other-tab` prevents the side panel from claiming the new tab. */
  const getPanelOpenState = useCallback(async (forTabId?: number | null): Promise<{ open: boolean; tabId: number | null; injectedOnDemand: boolean }> => {
    try {
      const res: any = await chrome.runtime.sendMessage({ action: 'getSidePanelState', tabId: forTabId ?? undefined });
      return {
        open: res?.open === true,
        tabId: res?.tabId ?? null,
        injectedOnDemand: res?.injectedOnDemand === true,
      };
    } catch {
      return { open: false, tabId: null, injectedOnDemand: false };
    }
  }, []);

  /** Pull the current panel state from a tab's content script. */
  const pullState = useCallback(async (tid: number | null) => {
    setPanelLoading(true);
    setPanelError(null);
    if (!tid) {
      setMode(null);
      setPanelLoading(false);
      return;
    }
    try {
      const res: any = await chrome.tabs.sendMessage(tid, { action: 'getPanelState' });
      if (tid !== tabIdRef.current) return; // stale pull — the active tab changed
      if (res?.state?.mode === 'video') {
        panelPollCountRef.current = 0;
        log('[SIDEPANEL] getPanelState → video mode', { tid, cues: res.state.cues?.length, status: res.state.subtitleStatus });
        setVideoState(res.state);
        setMode('video');
        setMismatchDismissed(false);
        setPanelLoading(false);
      } else if (res?.state?.mode === 'page') {
        panelPollCountRef.current = 0;
        log('[SIDEPANEL] getPanelState → page mode', { tid, status: res.state.pageTranslationStatus });
        setPageState(res.state);
        setLookup(res.state.lookup || null);
        setMode('page');
        setPanelLoading(false);
      } else {
        // Content script is present but reports no active mode yet (panelOpen /
        // pageTranslationTabOpen lifecycle not asserted, or the page finished
        // loading after the panel opened so the background's onOpened assert
        // reached no listener). The side panel being open on this tab IS the
        // authoritative signal (page-content.js trusts it over a stale close),
        // so assert it once directly and let the retry loop resolve the mode.
        if (!openStateAssertedTabsRef.current.has(tid)) {
          openStateAssertedTabsRef.current.add(tid);
          log('[SIDEPANEL] content script has no mode yet → asserting panelOpenState(true)', { tid });
          chrome.tabs.sendMessage(tid, { action: 'panelOpenState', open: true }).catch(() => {});
        }
        // Leave panelLoading on so the retry loop re-pulls until it resolves.
      }
    } catch (err) {
      if (tid !== tabIdRef.current) return; // stale pull — ignore      // No content script (or not ready yet) — keep loading; the retry loop
      // recovers once the content script is injected / this tab is supported.
      const e = err as { message?: string } | undefined;
      // No receiver: this tab predates the extension (or the extension was just
      // reloaded). Ask the background to inject the missing bundles on demand
      // and let the retry loop re-pull; the injected scripts are marker-guarded
      // so this can never double-inject. SPEC-086 §11 / ARCH-019.
      if (tid != null && !ensureRequestedTabsRef.current.has(tid)) {
        ensureRequestedTabsRef.current.add(tid);
        log('[SIDEPANEL] no content script → requesting on-demand injection', { tid });
        chrome.runtime.sendMessage({ action: 'ensureContentScript', tabId: tid })
          .then((res: any) => {
            log('[SIDEPANEL] on-demand injection result', { tid, res });
            if (res?.injected) setInjectedOnDemand(true);
            // The tab was still loading; its manifest scripts are about to be
            // injected. Allow another ask if the next pull still finds nothing.
            if (res?.reason === 'tab-loading') ensureRequestedTabsRef.current.delete(tid);
            if (res?.reason === 'needs-reload') {
              // Content scripts from a previous extension version are still in
              // the page (orphaned, so messaging fails). Injecting a second copy
              // would duplicate their DOM listeners (two dictionary modals), so
              // the background refuses; stop the retry loop and surface the
              // reload hint immediately instead of polling for ~4 s.
              log('[SIDEPANEL] tab needs a reload (stale content scripts)', { tid, res });
              setNeedsReload(true);
              setPanelLoading(false);
              setPanelError(t('pageUnavailable'));
            }
          })
          .catch(() => {});
      }
      // Capture the tab URL so we can tell whether the pull is aimed at a tab
      // that actually hosts our content script (video hosts) vs a tab that
      // legitimately has none (chrome://, the chrome Web Store, an unsupported
      // site). This is the key to distinguishing a real co-injection race from a
      // wrong-tab / unsupported-page pull.
      let tabUrl = 'unknown';
      if (tid != null) {
        try {
          const t = await chrome.tabs.get(tid);
          tabUrl = t?.url || t?.pendingUrl || 'no-url';
        } catch {
          tabUrl = 'tab-get-failed';
        }
      }
      logwarn('[SIDEPANEL] getPanelState failed (no content script?)', {
        tid,
        tabUrl,
        err: e?.message ?? String(err),
        tabIdRef: tabIdRef.current,
      });
    }
  }, []);

  const selectTab = useCallback((next: SidePanelTab) => {
    setSelectedTab(next);
    const tid = tabIdRef.current;
    const patch: Record<string, unknown> = { sidePanelTab: next };
    // Remember the sub-tab per browser tab so switching back to a tab and
    // reopening the panel restores that tab's own sub-tab ('subtitles' or
    // 'page-translation') rather than the last-used one globally.
    if (tid != null) {
      chrome.storage.local.get('sidePanelTabByTab').then((store) => {
        const map: Record<string, string> = { ...((store as any)['sidePanelTabByTab'] || {}) };
        map[String(tid)] = next;
        chrome.storage.local.set({ sidePanelTabByTab: map }).catch(() => {});
      }).catch(() => {});
    }
    chrome.storage.local.set(patch).catch(() => {});
  }, []);

  // ── Active tab tracking ──
  useEffect(() => {
    const refresh = async (tid?: number) => {
      const target = tid ?? (await getActiveTabId());
      // Only clear the prior tab's state when the active tab actually changed.
      // A same-tab onUpdated (e.g. YouTube re-asserts status:'complete' during
      // player init) must not reset mode → null, or the panel flips back to the
      // loading/error state and can strand the learner on "page cannot be
      // translated" even though the subtitles resolved fine moments earlier.
      const previous = tabIdRef.current;
      const tabChanged = target !== previous;
      setTabId(target);
      // Sync the ref immediately (not just on the next render via `tabIdRef.current
      // = tabId`). Otherwise the first pullState's stale check (`tid !==
      // tabIdRef.current`) compares against the old/null tab and silently discards
      // content-entry's first valid getPanelState response — leaving mode stuck.
      tabIdRef.current = target;
      if (tabChanged) {
        setMode(null);
        setVideoState(null);
        setPageState(null);
        setLookup(null);
        // The injection hint is per tab-load; the next tab's state is pulled
        // below (and re-derived from getSidePanelState).
        setInjectedOnDemand(false);
        setNeedsReload(false);
        panelPollCountRef.current = 0;
      }
      // If the panel is not actually open on this tab right now (switching tabs
      // closes it), go neutral and don't pull/claim — the panel re-pulls when it
      // reopens on this tab (sidePanelOpenState {open:true}).
      const st = await getPanelOpenState(target);
      if (tabIdRef.current === target) setInjectedOnDemand(st.injectedOnDemand);
      if (!st.open || st.tabId !== target) {
        setPanelLoading(false);
        setPanelError(null);
        setMode(null);
        setVideoState(null);
        setPageState(null);
        setLookup(null);
        return;
      }
      await pullState(target);
    };
    refresh();

    const onActivated = (info: chrome.tabs.TabActiveInfo) => {
      refresh(info.tabId);
    };
    const onUpdated = (tid: number, changeInfo: chrome.tabs.TabChangeInfo) => {
      if (changeInfo.status === 'complete' && tid === tabIdRef.current) {
        refresh(tid);
      }
    };
    chrome.tabs.onActivated.addListener(onActivated);
    chrome.tabs.onUpdated.addListener(onUpdated);
    return () => {
      chrome.tabs.onActivated.removeListener(onActivated);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }, [getActiveTabId, getPanelOpenState, pullState]);

  // ── Auto-recovery ──
  // When the panel first opens, the content script may not have finished its
  // lifecycle setup yet (panelOpenState / pageTranslationVisibility race the
  // side panel's getPanelState pull), so getPanelState can return no active
  // mode and leave the panel blank. Keep re-pulling briefly so the panel
  // resolves on its own, then degrade to a friendly error + Retry instead of a
  // dead/blank panel that requires closing and reopening the panel.
  useEffect(() => {
    if (mode !== null || panelError) {
      panelPollCountRef.current = 0;
      return;
    }
    if (!panelLoading) return;
    const timer = setInterval(() => {
      if (mode !== null || panelError) return;
      panelPollCountRef.current += 1;
      if (panelPollCountRef.current > 8) {
        logwarn('[SIDEPANEL] mode never resolved after polling — showing error + retry', {
          attempts: panelPollCountRef.current,
          tabId: tabIdRef.current,
        });
        setPanelLoading(false);
        setPanelError(t('pageUnavailable'));
        return;
      }
      log('[SIDEPANEL] retrying getPanelState pull', { attempt: panelPollCountRef.current, tabId: tabIdRef.current });
      pullState(tabIdRef.current);
    }, 500);
    return () => clearInterval(timer);
  }, [mode, panelError, panelLoading, pullState]);

  const retryPanelResolve = useCallback(() => {
    panelPollCountRef.current = 0;
    setPanelError(null);
    setPanelLoading(true);
    pullState(tabIdRef.current);
  }, [pullState]);

  // ── Port to background: receives content-script state pushes ──
  useEffect(() => {
    const port = chrome.runtime.connect({ name: 'lpv-sidepanel' });
    port.onMessage.addListener((msg: any) => {
      if (!msg || msg.tabId !== tabIdRef.current) return;
      if (msg.action === 'panelState') {
        log('[SIDEPANEL] port panelState', { tabId: msg.tabId, ref: tabIdRef.current, cues: msg.state?.cues?.length, status: msg.state?.subtitleStatus });
        setVideoState(msg.state);
        setMode('video');
        setMismatchDismissed(false);
        setPanelLoading(false);
        setPanelError(null);
      } else if (msg.action === 'pageModeState') {
        setPageState(msg.state);
        setMode('page');
        setMismatchDismissed(false);
        setPanelLoading(false);
        setPanelError(null);
        if (msg.state?.lookup) setLookup(msg.state.lookup);
      } else if (msg.action === 'playbackTime') {
        if (typeof msg.time === 'number') {setCurrentTime(msg.time);extensionStudyMedia(msg.time,msg.playing===true);}
      } else if (msg.action === 'pageLookup') {
        setLookup(msg.payload);
        extensionStudyDirect();
      } else if (msg.action === 'studyInteraction') {
        extensionStudyDirect();
      } else if (msg.action === 'pageModalEvent') {
        pageModalEventRef.current(msg.event);
      } else if (msg.action === 'sidePanelOpenState') {
        setPanelOpen(msg.open === true);
        if (msg.open === true && msg.tabId === tabIdRef.current) {
          // Panel (re)opened on the current tab — re-pull fresh state (clears any
          // stale "closed" neutral state or lingering poll error). The background
          // posts this only AFTER awaiting on-demand injection, so re-reading the
          // injection state here is race-free (unlike the mount-time query).
          panelPollCountRef.current = 0;
          setPanelError(null);
          setPanelLoading(true);
          getPanelOpenState(tabIdRef.current)
            .then((st) => { if (tabIdRef.current === msg.tabId) setInjectedOnDemand(st.injectedOnDemand); })
            .catch(() => {});
          pullState(tabIdRef.current);
        }
      }
    });
    return () => {
      port.disconnect();
    };
  }, [pullState, getPanelOpenState]);

  // Keep the System theme in sync while the side panel remains open.
  useEffect(() => {
    if (theme !== 'system' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme('system');
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, [theme]);

  // ── Locale + first-run language setup ──
  useEffect(() => {
    (async () => {
      const {
        l1Language,
        l2Language,
        languageSetupCompleted,
        sidePanelTab,
        theme: savedTheme,
      } = await chrome.storage.local.get([
        'l1Language',
        'l2Language',
        'languageSetupCompleted',
        'sidePanelTab',
        'theme',
      ]);
      // SPEC-086 §2.4: never fall back to a default pair. A pair counts as
      // chosen only when BOTH codes are valid for their role, and the gate is
      // decided from the pair itself — never from the completion flag alone, so
      // a cleared/corrupt pair re-gates instead of silently using a half-empty
      // language state. A stored pair from before this gate counts as completed
      // (migrate the flag lazily so existing installs are not sent through
      // setup); the flag is a record, not the decision input.
      const pairChosen = hasChosenLanguagePair(l1Language, l2Language);
      const setupDone = languageSetupCompleted === true;
      if (pairChosen) {
        if (!setupDone) {
          chrome.storage.local.set({ languageSetupCompleted: true }).catch(() => {});
          log('[SIDEPANEL] existing language pair found → marking language setup complete', {
            l1: l1Language,
            l2: l2Language,
          });
        }
        setL1Code(l1Language);
        setL2Code(l2Language);
        setNeedsLanguageSetup(false);
        await setLocale(l1Language);
      } else {
        // First run: suggest L1 (a previously saved valid L1 if any, else the
        // browser UI language), leave L2 empty and require the learner to choose
        // both before any content work starts.
        const suggestedL1 = isSupportedL1(l1Language) ? l1Language : browserSuggestedL1();
        setL1Code(suggestedL1);
        setL2Code('');
        setNeedsLanguageSetup(true);
        log('[SIDEPANEL] first run: no saved language pair — showing language setup gate', {
          suggestedL1,
          storedL1: l1Language ?? null,
          storedL2: l2Language ?? null,
          setupDone,
        });
        await setLocale(suggestedL1);
      }
      if (sidePanelTab === 'subtitles' || sidePanelTab === 'page-translation') {
        setSelectedTab(sidePanelTab);
      }
      const nextTheme: Theme = savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : 'system';
      setTheme(nextTheme);
      applyTheme(nextTheme);
      setLocaleVersion((v) => v + 1);
    })();
    const onChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      area: string,
    ) => {
      if (area === 'local' && changes.l1Language) {
        const next = changes.l1Language.newValue || 'en';
        setL1Code(next);
        setLocale(next).then(() => setLocaleVersion((v) => v + 1));
      }
      if (area === 'local' && changes.l2Language) {
        setL2Code(changes.l2Language.newValue || 'en');
      }
      if (area === 'local' && changes.sidePanelTab) {
        const next = changes.sidePanelTab.newValue;
        if (next === 'subtitles' || next === 'page-translation') setSelectedTab(next);
      }
      if (area === 'local' && changes.theme) {
        const next: Theme = changes.theme.newValue === 'light' || changes.theme.newValue === 'dark'
          ? changes.theme.newValue
          : 'system';
        setTheme(next);
        applyTheme(next);
      }
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);

  const sendToTab = useCallback((action: string, payload: object = {}) => {
    const tid = tabIdRef.current;
    if (!tid) return Promise.resolve(undefined);
    return chrome.tabs.sendMessage(tid, { action, ...payload }).catch(() => undefined);
  }, []);

  const openPageModal = useCallback((pageModal: PageModal) => {
    sendToTab('openPageModal', { modal: pageModal, theme });
  }, [sendToTab, theme]);

  const requestSubtitleDetection = useCallback((retry = false) => {
    if (!tabId || mode !== 'video') return;
    setSubtitleRequesting(true);
    sendToTab('requestSubtitleDetection', { retry }).finally(() => setSubtitleRequesting(false));
  }, [mode, sendToTab, tabId]);

  // Show the Subtitles tab optimistically while the tab's mode is still being
  // resolved (mode === null), so a video page shows the subtitles tab instead of
  // jumping straight to the Page Translation tab. The TAB BAR itself only
  // renders once the mode (or its error) is known: right after the first-run
  // language gate the panel shows the loading state alone instead of two empty
  // tabs (SPEC-086 §11.1 onboarding refinement).
  const subtitlesAvailable = mode === 'video' || !!videoState || mode === null;
  const activeTab: SidePanelTab = selectedTab === 'subtitles' && subtitlesAvailable
    ? 'subtitles'
    : 'page-translation';

  // No subtitle detection or page tokenization/translation work is claimed
  // until the learner has a chosen L1/L2 pair (SPEC-086 §2.4) — otherwise the
  // first-run gate would tokenize/translate into the legacy default language.
  const languageReady = needsLanguageSetup === false;

  useEffect(() => {
    if (!tabId || !panelOpen || !languageReady) return;
    requestSubtitleDetection();
  }, [activeTab, requestSubtitleDetection, tabId, panelOpen, languageReady]);

  useEffect(() => {
    if (!tabId || !languageReady) return;
    let cancelled = false;
    (async () => {
      // Never claim the panel is open to the page-translation tab on a tab
      // unless the panel is actually open on it. On a tab switch the background
      // closes the panel and resets its open state synchronously, so this
      // returns false here and the new tab is left alone (the tokenizing-on-
      // tab-switch bug). 
      const st = await getPanelOpenState(tabId);
      if (cancelled) return;
      const isOpenForTab = panelOpen && st.open && st.tabId === tabId;
      sendToTab('pageTranslationVisibility', {
        open: isOpenForTab && activeTab === 'page-translation',
      });
    })();
    return () => { cancelled = true; };
  }, [activeTab, sendToTab, tabId, panelOpen, getPanelOpenState, languageReady]);

  // Restore the per-tab sub-tab when the panel (re)opens on a tab: each browser
  // tab remembers which sub-tab ('subtitles' / 'page-translation') the panel
  // was last on for it, per SPEC-086 §2.2 per-tab tracking. Falls back to the
  // global last-selected tab.
  useEffect(() => {
    if (!panelOpen || tabId == null) return;
    let cancelled = false;
    (async () => {
      const store: any = await chrome.storage.local.get(['sidePanelTabByTab', 'sidePanelTab']);
      if (cancelled) return;
      const perTab = store.sidePanelTabByTab?.[String(tabId)] as SidePanelTab | undefined;
      if (perTab === 'subtitles' || perTab === 'page-translation') {
        setSelectedTab(perTab);
      } else if (store.sidePanelTab === 'subtitles' || store.sidePanelTab === 'page-translation') {
        setSelectedTab(store.sidePanelTab as SidePanelTab);
      }
    })();
    return () => { cancelled = true; };
  }, [panelOpen, tabId]);

  const handleSeek = useCallback((timeSec: number) => {
    sendToTab('panelSeek', { timeSec });
  }, [sendToTab]);

  const closePanel = useCallback(async () => {
    // Closing the panel stops the side panel from claiming the active tab;
    // the background's chrome.sidePanel.onClosed then restores the page.
    setPanelOpen(false);
    try {
      // Chrome 141+ closes programmatically. The panel is a GLOBAL side panel
      // (manifest side_panel.default_path, no per-tab setOptions), so
      // close({ tabId }) rejects on Chrome 145+ when only the global panel is
      // open. Pass windowId instead — that closes the global panel in the
      // hosting window on every Chrome 141+ version.
      if (chrome.sidePanel?.close) {
        const win = await chrome.windows.getCurrent();
        if (win?.id != null) {
          await chrome.sidePanel.close({ windowId: win.id });
        }
      }
    } catch {}
  }, [mode, sendToTab]);

  const switchL2 = useCallback(() => {
    const mismatch =
      mode === 'video' ? videoState?.mismatch : mode === 'page' ? pageState?.mismatch : null;
    if (!mismatch) return;
    const l1 = mode === 'video' ? videoState?.l1Code : pageState?.l1Code;
    sendToTab('changeLanguage', { l1: l1 ?? 'en', l2: mismatch.detected });
    setMismatchDismissed(true);
  }, [videoState, pageState, mode, sendToTab]);

  /** Reload the active tab. The background closes the panel on navigation, so
   *  the learner reopens it afterwards and the fresh document's manifest
   *  content scripts take over (the on-demand injection hint disappears). */
  const reloadTab = useCallback(() => {
    const tid = tabIdRef.current;
    if (tid == null) return;
    log('[SIDEPANEL] reload requested from on-demand-injection hint', { tid });
    chrome.tabs.reload(tid).catch(() => {});
  }, []);

  const mismatch =
    (mode === 'video' && videoState?.mismatch) || (mode === 'page' && pageState?.mismatch) || null;
  const mismatchShown = mismatch && !mismatchDismissed ? mismatch : null;

  // If the content script pushed parsed cues, the subtitles are available — show
  // the transcript even if `subtitleStatus` is momentarily off (e.g. the pull
  // raced the detection lifecycle and reported 'idle'/'empty' while cues exist).
  const subtitleStatus = videoState?.cues?.length
    ? 'ready'
    : (videoState?.subtitleStatus || 'idle');

  // On-demand injection hint (SPEC-086 §11): the tab was open before the
  // extension was installed, so the background injected the content scripts
  // after the fact. Most surfaces recover; Netflix-style detection needs its
  // document_start MAIN-world hook and cannot, so when detection is still empty
  // (or the mode never resolves) offer a reload instead of looking broken.
  // Only surfaces that genuinely cannot recover without a fresh document:
  // YouTube detection is triggered on demand and works in an injected tab, so a
  // caption-less YouTube video must not be told to reload. The webRequest-based
  // hosts (Prime/Disney/Hulu/Max) and Netflix can miss their detection window
  // when the tab predates the install, so those do get the hint.
  const videoHostUrl = videoState?.pageUrl || '';
  const youtubePage = /(^|\.)youtube\.com/i.test(videoHostUrl);
  const contentNeedsReload = (mode === 'video' && !youtubePage
      && subtitleStatus !== 'ready' && subtitleStatus !== 'detecting')
    || (mode === 'page' && activeTab === 'page-translation' && (!!panelError || pageState?.pageTranslationStatus === 'error'))
    || (mode === null && !!panelError);
  const reloadHintShown = languageReady && (injectedOnDemand || needsReload) && contentNeedsReload;

  // SPEC-086 §11.1 onboarding: a tab opened before the extension was installed
  // cannot be made usable without a fresh document. The refresh notice is then
  // the panel's ONLY content — no tab bar and no "No subtitles found + Retry",
  // which are both useless there and read as contradictory (the learner is
  // being told to refresh and to retry at the same time).
  const refreshOnly = reloadHintShown;
  const openHelp = () => {
    const topic = activeTab === 'page-translation' ? 'reading' : 'watching';
    if (refreshOnly || mode === null) setPanelHelp(topic);
    else openPageModal({ kind: 'help', topic });
  };
  // Mode still resolving right after the language gate: show the loading state
  // alone; the tab bar appears once we know which tabs are meaningful.
  const resolvingOnly = languageReady && !refreshOnly && panelLoading && mode === null && !panelError;

  useEffect(() => {
    if (refreshOnly) {
      log('[SIDEPANEL] refresh-only state (tab predates install)', {
        injectedOnDemand, needsReload, mode, panelError,
      });
    } else if (resolvingOnly) {
      log('[SIDEPANEL] loading-only state (mode resolving after language setup)', { panelLoading });
    }
  }, [refreshOnly, resolvingOnly, injectedOnDemand, needsReload, mode, panelError, panelLoading]);
  // Diagnostic (readable when pasted): if the subtitles tab lands on the
  // mode-unresolved terminal, log the state plainly so we can confirm whether the
  // page-reader "cannot translate page" message ever appears here after the fix.
  // The subtitles tab must surface subtitles states (Detecting / No subtitles /
  // Error / Ready — SPEC-086 §Phase 3), never the page-translation error.
  if (mode === null && panelError) {
    logwarn(`[SIDEPANEL] subtitles tab mode-unresolved terminal: mode=${String(mode)} activeTab=${String(activeTab)} panelError=${String(panelError)}`);
  }
  const subtitleContent = mode === null ? (
      // Mode not resolved yet: spinner while pulling, or a friendly error + Retry
      // if it never resolves. Rendered inside the subtitles tab so the tab bar
      // and header stay visible and the learner can still switch tabs.
      //
      // subtitleContent only renders when the SUBTITLES tab is active, so a
      // terminal mode miss must read as a subtitles problem — "No subtitles found"
      // + Retry — not the page-reader's "This page is unavailable for translation."
      // (SPEC-086 §Phase 3: subtitles states are Detecting / No subtitles / Error /
      // Ready; this content never shows the page-translation error.)
      <div className="lpv-ui-empty-state" role={panelError ? 'alert' : 'status'} aria-live="polite">
        {panelError ? (
          <>
            <p>{t('noSubtitlesFound')}</p>
            <Button variant="outline" size="sm" onClick={retryPanelResolve}>{t('retry')}</Button>
          </>
        ) : (
          <>
            <span className="lpv-ui-spinner" aria-hidden="true" />
            <p>{t('loadingSubtitles')}</p>
          </>
        )}
      </div>
    ) : mode === 'video' && videoState && subtitleStatus === 'ready' ? (
      <SavedWordsProvider l2Code={videoState.l2Code}>
        <TranscriptAppInner
          cues={videoState.cues}
          activeCueIdx={videoState.activeCueIdx}
          translationActive={panelOpen&&languageReady&&activeTab==='subtitles'}
          currentTime={currentTime}
          l2Code={videoState.l2Code}
          l1Code={videoState.l1Code}
          onSeekTo={handleSeek}
          loadingL2={videoState.loadingL2}
          localeVersion={localeVersion + (videoState.localeVersion ?? 0)}
          videoTitle={videoState.videoTitle}
          pageUrl={videoState.pageUrl}
          onDictionaryOpen={(request: DictionaryModalRequest | null) => {
            if (request) openPageModal({ kind: 'dictionary', ...request });
          }}
          onLineExplainOpen={(request: LineExplanationRequest | null) => {
            if (request) openPageModal({ kind: 'line-explanation', request });
          }}
          onRequireLogin={() => openPageModal({ kind: 'login' })}
        />
      </SavedWordsProvider>
    ) : subtitleStatus === 'detecting' || subtitleRequesting ? (
      <div className="lpv-ui-empty-state" role="status" aria-live="polite">
        <span className="lpv-ui-spinner" aria-hidden="true" />
        <p>{t('detectingSubtitles')}</p>
      </div>
    ) : subtitleStatus === 'error' ? (
      <div className="lpv-ui-empty-state" role="alert">
        <p>{videoState?.subtitleError || t('failedToLoadSubtitles')}</p>
        <Button variant="outline" size="sm" onClick={() => requestSubtitleDetection(true)}>
          {t('retry')}
        </Button>
      </div>
    ) : subtitleStatus === 'empty' || mode === 'video' ? (
      <div className="lpv-ui-empty-state" role="status" aria-live="polite">
        <p>{t('noSubtitlesFound')}</p>
        <Button variant="outline" size="sm" onClick={() => requestSubtitleDetection(true)}>
          {t('retry')}
        </Button>
      </div>
    ) : (
      <div className="lpv-ui-empty-state">
        <p>{t('startPlaying')}</p>
      </div>
    );

  const pageTranslationContent = activeTab === 'page-translation' ? (
      <PageTranslationPanel
        active={panelOpen&&languageReady}
        onRequireLogin={()=>openPageModal({kind:'login'})}
        tabId={tabId}
        l1Code={pageState?.l1Code || l1Code}
        l2Code={pageState?.l2Code || l2Code}
        pageUrl={pageState?.pageUrl}
        lookup={lookup}
        onExplainBlock={(text) => openPageModal({
          kind: 'line-explanation',
          request: {
            cue: { text, start: 0, end: 0 },
            l1Code: pageState?.l1Code || l1Code,
            l2Code: pageState?.l2Code || l2Code,
          },
        })}
      />
  ) : null;

  // Diagnostic: whenever the panel could be stuck in a loading/error state,
  // log the computed state so we can pinpoint why subtitles aren't showing.
  // For page mode this captures the resolved page-translation state so a
  // non-crash blank (mode=page + page-translation tab with no ready content) is
  // diagnosable from the console rather than reading as an unlabeled void.
  const currentL2Code = mode === 'video' ? videoState?.l2Code ?? l2Code : mode === 'page' ? pageState?.l2Code ?? l2Code : l2Code;
  useExtensionStudy(panelOpen&&languageReady&&!panelLoading&&!panelError
    ? mode==='video'&&activeTab==='subtitles'&&subtitleStatus==='ready'?'video'
      : mode==='page'&&activeTab==='page-translation'&&pageState?.pageTranslationStatus==='ready'?'reading':null
    :null,currentL2Code,tabId);
  if (mode === 'page' || panelError || (mode !== null && panelLoading)) {
    log('[SIDEPANEL] page/loading state', {
      mode, activeTab, panelLoading, panelError,
      pageStatus: pageState?.pageTranslationStatus, pageError: pageState?.pageTranslationError,
      hasPageUrl: !!pageState?.pageUrl, hasPageState: !!pageState,
      tabId, l1Code, l2Code, currentL2Code,
    });
  }

  /** Retranslate the extension UI the moment an L1 row is picked, before the
   *  pair is confirmed — apps/web language-picker parity (`switchLocale()` runs
   *  on L1 select). Nothing is persisted here: storage is still written only by
   *  applyLanguagePair (Confirm / Continue), so cancelling the dialog leaves the
   *  stored pair untouched (the session's UI language follows the preview). */
  const previewL1 = useCallback(async (nextL1: string) => {
    if (!isSupportedL1(nextL1) || nextL1 === l1Code) return;
    setL1Code(nextL1);
    await setLocale(nextL1);
    setLocaleVersion((version) => version + 1);
    log('[SIDEPANEL] L1 row picked → UI locale switched immediately', { nextL1 });
  }, [l1Code]);

  /** Persist a chosen pair and close the first-run gate if it was open. Shared
   *  by the change-language dialog and the setup gate so both write the same
   *  keys (including the completion flag that stops the gate reappearing). */
  const applyLanguagePair = useCallback(async (nextL1: string, nextL2: string, traditional: boolean, traditionalEdited: boolean) => {
    await chrome.storage.local.set({
      l1Language: nextL1,
      l2Language: nextL2,
      languageSetupCompleted: true,
    });
    // SPEC-135 EXT-30: keep the synced SettingsV2 script preference in step with
    // the picker's legacy flat key (the picker also offers the character set).
    // The script control is shown only for Mandarin. Other language
    // confirmations mirror their existing settings without manufacturing an
    // explicit traditional=false edit for the newly selected language.
    if (nextL2 === 'zh' && traditionalEdited) {
      await mutateSettings({ l2: { [nextL2]: { display: { traditional } } } }, nextL2);
    } else {
      await loadSettings();
    }
    if (nextL1 !== l1Code) {
      setL1Code(nextL1);
      await setLocale(nextL1);
      setLocaleVersion((version) => version + 1);
    }
    setL2Code(nextL2);
    // Leaving the gate also re-arms the normal panel (tabs + claiming effects)
    // and clears any mode-poll error accumulated while it was open.
    setNeedsLanguageSetup(false);
    setPanelError(null);
    panelPollCountRef.current = 0;
    // Re-resolve the tab now that the gate is gone: while it was open the
    // panel never claimed the tab, so the earlier mode pull may have left it
    // unresolved (and the auto-recovery loop stops once `panelLoading` is off).
    setPanelLoading(true);
    pullState(tabIdRef.current);
    log('[SIDEPANEL] language pair applied', { l1: nextL1, l2: nextL2, traditional });
    sendToTab('changeLanguage', { l1: nextL1, l2: nextL2 });
  }, [l1Code, sendToTab, pullState]);

  const handleLanguageConfirm = useCallback(async (nextL1: string, nextL2: string, traditional: boolean, traditionalEdited: boolean) => {
    setLanguagePickerOpen(false);
    await applyLanguagePair(nextL1, nextL2, traditional, traditionalEdited);
  }, [applyLanguagePair]);

  /** First-run gate confirm: same write path, then the panel resumes normally. */
  const handleLanguageSetupComplete = useCallback(async (nextL1: string, nextL2: string, traditional: boolean, traditionalEdited: boolean) => {
    await applyLanguagePair(nextL1, nextL2, traditional, traditionalEdited);
  }, [applyLanguagePair]);

  const handleThemeChange = useCallback((nextTheme: Theme) => {
    setTheme(nextTheme);
    applyTheme(nextTheme);
  }, []);

  pageModalEventRef.current = (event: any) => {
    if (!event?.action) return;
    if (event.action === 'languageConfirm') {
      handleLanguageConfirm(event.l1Code, event.l2Code, event.traditional === true, event.traditionalEdited === true).catch(() => {});
    } else if (event.action === 'themeChange' && (event.theme === 'light' || event.theme === 'dark' || event.theme === 'system')) {
      handleThemeChange(event.theme);
    }
  };

  return (
    <PanelErrorBoundary>
    <div className="lpv-app-shell" data-theme={theme}>
      <header className="lpv-app-topbar">
        {/* Brand doubles as the top bar's web destination (SPEC-086 §2.1,
         * amended): clicking it opens languageplayer.io in a new tab. A real
         * <a> keeps it keyboard/middle-click friendly; target=_blank keeps the
         * side-panel document itself from navigating away. */}
        <a
          className="lpv-app-brand"
          href={LANGUAGE_PLAYER_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Language Player"
        >
          <img
            className="lpv-app-logo"
            src={chrome.runtime.getURL('src/language-player-logo-64.png')}
            alt=""
            width="24"
            height="24"
          />
          <span className="lpv-app-wordmark">Language Player</span>
        </a>
        <div className="lpv-app-topbar-actions">
          {/* Hidden until a pair exists: showing "English" (the legacy default)
           * during first-run setup is exactly the misleading state the setup
           * gate replaces (SPEC-086 §2.4). */}
          {needsLanguageSetup === false && (
            <Button
              variant="ghost"
              size="sm"
              className="lpv-language-trigger"
              aria-haspopup="dialog"
              onClick={() => setLanguagePickerOpen(true)}
            >
              {languageName(currentL2Code, l1Code)}
              <ChevronDown size={14} strokeWidth={2} className={`lpv-chevron${languagePickerOpen ? ' is-open' : ''}`} />
            </Button>
          )}
          {/* Also hidden until a pair exists: its Settings/Profile dialogs take
           * an L2 code and would open against an empty pair during setup. */}
          {needsLanguageSetup === false && (
            <UserMenu
              onSettings={() => openPageModal({ kind: 'settings', l2Code: currentL2Code })}
              onHelp={openHelp}
              onAbout={() => openPageModal({ kind: 'about' })}
              onLogin={() => openPageModal({ kind: 'login' })}
              onAccount={(auth) => openPageModal({ kind: 'account', auth, l1Code, l2Code: currentL2Code })}
            />
          )}
          {needsLanguageSetup === true && (
            <Button variant="ghost" size="sm" onClick={() => setPanelHelp('watching')}>{t('help')}</Button>
          )}
          <Button variant="ghost" size="icon" aria-label={t('closePanel')} onClick={closePanel}>
            <span aria-hidden="true">×</span>
          </Button>
        </div>
      </header>

      {mismatchShown && needsLanguageSetup === false && !refreshOnly && !resolvingOnly && (
        <div id="lpv-mismatch-banner" style={{ display: 'block' }}>
          <div className="lpv-mismatch-content">
            <span className="lpv-mismatch-icon">⚠️</span>
            <span className="lpv-mismatch-text">
              {t('l2Mismatch', [languageName(mismatchShown.detected, l1Code), languageName(mismatchShown.saved, l1Code)])}
            </span>
          </div>
          <div className="lpv-mismatch-actions">
            <button className="lpv-mismatch-switch-btn" onClick={switchL2}>
              {t('l2MismatchSwitch', [languageName(mismatchShown.detected, l1Code)])}
            </button>
            <button className="lpv-mismatch-dismiss-btn" onClick={() => setMismatchDismissed(true)}>
              {t('close')}
            </button>
          </div>
        </div>
      )}

      {needsLanguageSetup === true ? (
        /* First run (SPEC-086 §2.4): no default pair, so ask for L1 + L2
         * before any subtitles/page work is claimed. */
        <LanguageSetupGate
          initialL1={l1Code || browserSuggestedL1()}
          onComplete={handleLanguageSetupComplete}
          onPreviewL1={previewL1}
        />
      ) : needsLanguageSetup === null ? (
        /* Storage not read yet — never render the tabbed panel against an
         * unknown language pair (it would flash the legacy English default). */
        <div className="lpv-ui-empty-state" role="status" aria-live="polite">
          <span className="lpv-ui-spinner" aria-hidden="true" />
          <p>{t('loadingSubtitles')}</p>
        </div>
      ) : refreshOnly ? (
        /* Tab opened before the extension was installed: the only useful action
         * is a refresh. No tabs, no subtitle error/retry (SPEC-086 §11.1). */
        <div className="lpv-ui-empty-state lpv-refresh-only" role="status">
          <p>{t('reloadNotice')}</p>
          <Button variant="outline" size="sm" onClick={reloadTab}>{t('refresh')}</Button>
        </div>
      ) : resolvingOnly ? (
        /* Mode still resolving after the language gate — loading only, so the
         * learner never sees two empty, useless tabs. */
        <div className="lpv-ui-empty-state" role="status" aria-live="polite">
          <span className="lpv-ui-spinner" aria-hidden="true" />
          <p>{t('loadingSubtitles')}</p>
        </div>
      ) : (
      <Tabs value={activeTab} onValueChange={(value) => selectTab(value as SidePanelTab)} className="lpv-app-main">
        <TabsList className="lpv-app-tabs">
          {subtitlesAvailable && <TabsTrigger value="subtitles">{t('subtitles')}</TabsTrigger>}
          <TabsTrigger value="page-translation">{t('pageTranslation')}</TabsTrigger>
        </TabsList>
        <TabsContent value="subtitles" className="lpv-app-tabpanel" id="lpv-panel-content">
          <PanelErrorBoundary>{subtitleContent}</PanelErrorBoundary>
        </TabsContent>
        <TabsContent value="page-translation" className="lpv-app-tabpanel" id="lpv-panel-content">
          <PanelErrorBoundary>{pageTranslationContent}</PanelErrorBoundary>
        </TabsContent>
      </Tabs>
      )}

      {panelHelp && <HelpModal open initialTopic={panelHelp} onOpenChange={open => { if (!open) setPanelHelp(null); }} />}
      <LanguagePicker
        open={languagePickerOpen}
        l1Code={l1Code}
        l2Code={currentL2Code}
        onOpenChange={setLanguagePickerOpen}
        onConfirm={handleLanguageConfirm}
        onPreviewL1={previewL1}
      />
    </div>
    </PanelErrorBoundary>
  );
}

// Surface any uncaught error / unhandled rejection in the side panel's own
// devtools console so a render/runtime failure is diagnosable instead of a
// silent blank or a bare "page cannot be translated" with no cause. The detail
// is flattened to a string (not a collapsed object) so the copied log shows the
// real message + location + first stack frame.
window.addEventListener('error', (event) => {
  try {
    const loc = [event?.filename, event?.lineno, event?.colno].filter(Boolean).join(':');
    const frame = event?.error?.stack?.split('\n')[1]?.trim?.() || '';
    logerr(`[SIDEPANEL] uncaught error: ${event?.message || '(no message)'}${loc ? ` @ ${loc}` : ''}${frame ? ` | ${frame}` : ''}`);
  } catch {}
});
window.addEventListener('unhandledrejection', (event) => {
  try {
    let reason = event?.reason;
    let name = reason?.name ? `${reason.name}: ` : '';
    let msg = reason?.message ? String(reason.message) : String(reason);
    let frame = '';
    if (reason?.stack) frame = (String(reason.stack).split('\n')[1] || '').trim();
    logerr(`[SIDEPANEL] unhandled rejection: ${name}${msg}${frame ? ` | ${frame}` : ''}`);
  } catch {}
});

const container = document.getElementById('lpv-side-panel-root');
if (container) {
  createRoot(container).render(<SidePanelApp />);
}
