import React, { useState } from 'react';
import { Bookmark, ChevronDown, User, Volume2 } from './Icons';
import { Dialog } from './ui/dialog';
import { Input } from './ui/input';
import { t } from '../i18n';
import { getAppsSrcUrl } from '@langplayer/shared';
import { Button } from './ui/button';
import { supportFeedbackUrl } from '../web-links';

const DOCS = [
  { id: 'watching', title: 'helpWatchingTitle', body: 'helpWatchingBody', headings: ['helpSupportedServices', 'helpWordLookup'] },
  { id: 'reading', title: 'helpReadingTitle', body: 'helpReadingBody', headings: ['helpInteractivity', 'helpPageDictionary'] },
  { id: 'settings', title: 'helpSettingsTitle', body: 'helpSettingsBody', headings: ['helpDisplayControls'] },
  { id: 'account', title: 'helpAccountTitle', body: 'helpAccountBody', headings: ['helpProfile', 'helpDeletion'] },
  { id: 'elsewhere', title: 'helpElsewhereTitle', body: 'helpElsewhereBody', headings: [] },
] as const;

export type HelpTopic = typeof DOCS[number]['id'];
interface HelpModalProps {
  open: boolean;
  initialTopic?: HelpTopic;
  onOpenChange: (open: boolean) => void;
}

const icons = { bookmark: Bookmark, down: ChevronDown, user: User, speaker: Volume2 };
const labels = new Set([
  'iSpeak', 'iLearning', 'continue', 'confirm', 'subtitles', 'translate', 'retry', 'refresh',
  'pageTranslation', 'followLink', 'settings', 'display', 'textSize', 'translationSize',
  'leading', 'phonetics', 'above', 'replace', 'off', 'allWords', 'hardWords', 'login',
  'forgotPassword', 'logout', 'learningLevel', 'subscription', 'myActivities',
  'deleteAccount', 'deleteConfirmation', 'savedWords', 'whereToStudy',
]);

// The adjacent description names the icon. No HTML, component names or URLs
// from a translation are inserted into the page.
function inline(text: string) {
  return text.split(/(\{[#@][a-zA-Z]+\})/).map((part, i) => {
    const key = part.slice(2, -1);
    if (part.startsWith('{#') && labels.has(key)) return <strong key={i}>{t(key)}</strong>;
    if (part.startsWith('{@') && Object.hasOwn(icons, key)) {
      const Icon = icons[key as keyof typeof icons];
      return <span key={i} aria-hidden="true" className="lpv-help-icon">
        <Icon size={14} strokeWidth={key === 'user' ? 1.8 : 2} />
      </span>;
    }
    return part;
  });
}

function sections(doc: typeof DOCS[number]) {
  return [doc.body, ...doc.headings].flatMap((id, i) => {
    const body = t(i ? `${id}Body` : id);
    const [text, tipsHeading, tips] = body.split(/\n\n## ([^\n]+)\n/);
    const section = { id, title: i ? t(id) : '', text: text ?? '' };
    return tipsHeading && tips ? [section, { id: 'help-tips', title: tipsHeading, text: tips }] : [section];
  });
}

export function HelpModal({ open, initialTopic = 'watching', onOpenChange }: HelpModalProps) {
  const [selected, setSelected] = useState<HelpTopic>(initialTopic);
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const visible = DOCS.filter(item => !query || [t(item.title), ...sections(item).flatMap(s => [
    s.title, s.text.replace(/\{#(\w+)\}/g, (_, key) => labels.has(key) ? t(key) : '').replace(/\{@\w+\}/g, ''),
  ])].join(' ').toLowerCase().includes(query));
  const doc = DOCS.find(item => item.id === selected) ?? DOCS[0];
  const content = sections(doc);

  async function openFeedback() {
    const { l1Language } = await chrome.storage.local.get('l1Language').catch(() => ({} as Record<string, unknown>));
    await chrome.tabs.create({ url: supportFeedbackUrl(l1Language, chrome.runtime.getManifest().version) }).catch(() => {});
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('help')} closeLabel={t('close')} className="lpv-help-dialog">
      <div className="lpv-help-layout">
        <aside className="lpv-help-sidebar">
          <Input type="search" value={search} onChange={event => setSearch(event.target.value)}
            placeholder={t('searchHelp')} aria-label={t('searchHelp')} />
          <nav className="lpv-help-nav" aria-label={t('help')}>
            {visible.map(item => (
              <button key={item.id} aria-current={item === doc ? 'page' : undefined}
                className={`lpv-help-nav-item ${item === doc ? 'is-active' : ''}`}
                onClick={() => setSelected(item.id)}>
                {t(item.title)}
              </button>
            ))}
            {!visible.length && <p role="status">{t('noResults')}</p>}
          </nav>
          {content.length > 1 && <p className="lpv-help-toc-title">{t('onThisPage')}</p>}
          {content.slice(1).map(section => (
            <a key={section.id} className="lpv-help-toc-item" href={`#${section.id}`}>{section.title}</a>
          ))}
        </aside>
        <article key={doc.id} className="lpv-help-content">
          <h3>{t(doc.title)}</h3>
          {content.map(section => (
            <section key={section.id} id={section.id}>
              {section.title && <h4>{section.title}</h4>}
              {section.text.split('\n\n').map((paragraph, i) => <p key={i}>{inline(paragraph)}</p>)}
            </section>
          ))}
          <div className="lpv-dialog-actions">
            <Button variant="outline" onClick={() => void openFeedback()}>{t('sendFeedback')}</Button>
          </div>
          {doc.id === 'elsewhere' && (
            <div className="lpv-dialog-actions">
              <Button onClick={() => chrome.tabs.create({ url: getAppsSrcUrl('ext-popup') }).catch(() => {})}>
                {t('whereToStudy')}
              </Button>
            </div>
          )}
        </article>
      </div>
    </Dialog>
  );
}
