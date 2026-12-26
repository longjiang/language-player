'use client';

import { useEffect, useRef, useState } from 'react';
import { Globe, MoreHorizontal, Pencil, Trash2, X } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface VisitedSite {
  url: string;
  title: string;
  visitedAt: number;
}

function faviconUrl(url: string): string {
  try {
    const host = new URL(url).hostname;
    return host ? `https://${host}/favicon.ico` : '';
  } catch {
    return '';
  }
}

interface VisitedSitesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sites: VisitedSite[];
  languageLabel: string;
  dateLocale: string;
  showTranslation?: boolean;
  titleTranslations?: Record<string, string>;
  onVisibleUrls?: (urls:string[])=>void;
  totalHistoryLanguages: number;
  onLoad: (url: string) => void;
  onRename: (url: string, title: string) => void;
  onDelete: (url: string) => void;
  onClearLanguage: () => void;
  onClearAll: () => void;
}

/** Web-reader visited-sites list with rename/delete and scoped clear. */
export function VisitedSitesDialog({
  open,
  onOpenChange,
  sites,
  languageLabel,
  dateLocale,
  showTranslation = false,
  titleTranslations,
  onVisibleUrls,
  totalHistoryLanguages,
  onLoad,
  onRename,
  onDelete,
  onClearLanguage,
  onClearAll,
}: VisitedSitesDialogProps) {
  const t = useT();
  const [editingUrl, setEditingUrl] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [menuUrl, setMenuUrl] = useState<string | null>(null);
  const [confirmingClear, setConfirmingClear] = useState(false);

  useEffect(() => {
    if (!open) {
      setEditingUrl(null);
      setMenuUrl(null);
      setConfirmingClear(false);
    }
  }, [open]);

  const historyList=useRef<HTMLUListElement|null>(null);
  useEffect(()=>{
    const list=historyList.current;
    if(!open||!list||!onVisibleUrls)return;
    if(typeof IntersectionObserver==='undefined'){onVisibleUrls(sites.slice(0,5).map(s=>s.url));return()=>onVisibleUrls([]);}
    const visible=new Set<string>();
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        const url=(entry.target as HTMLElement).dataset.visitedUrl;
        if(url){if(entry.isIntersecting)visible.add(url);else visible.delete(url);}
      }
      onVisibleUrls([...visible]);
    },{root:list.parentElement,rootMargin:'80px 0px'});
    list.querySelectorAll('[data-visited-url]').forEach(row=>observer.observe(row));
    return()=>{observer.disconnect();onVisibleUrls([]);};
  },[open,sites,onVisibleUrls,confirmingClear]);

  const commitRename = (url: string) => {
    onRename(url, editValue);
    setEditingUrl(null);
  };

  const formatVisitedDate = (ts: number): string => {
    try {
      return new Date(ts).toLocaleDateString(dateLocale, { year: 'numeric', month: 'short', day: 'numeric' });
    } catch {
      return new Date(ts).toLocaleDateString();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[80vh] flex-col sm:max-w-lg" showCloseButton={false}>
        <DialogHeader className="flex-row items-center justify-between gap-2">
          <DialogTitle>{t('title.visited_sites')}</DialogTitle>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={totalHistoryLanguages === 0 || confirmingClear}
              onClick={() => setConfirmingClear(true)}
            >
              {t('action.clear')}
            </Button>
            <DialogClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label={t('action.close')}
                title={t('action.close')}
              >
                <X className="h-4 w-4" />
              </Button>
            </DialogClose>
          </div>
        </DialogHeader>

        {confirmingClear ? (
          <div className="min-h-0 flex-1 overflow-y-auto py-1">
            <p className="text-sm text-muted-foreground">
              {t('msg.clear_history_prompt', {
                language: languageLabel,
                count: totalHistoryLanguages,
              })}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={sites.length === 0}
                onClick={() => {
                  onClearLanguage();
                  setConfirmingClear(false);
                }}
              >
                {t('action.clear_this_language')}
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => {
                  onClearAll();
                  setConfirmingClear(false);
                }}
              >
                {t('action.clear_all_languages', { count: totalHistoryLanguages })}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmingClear(false)}
              >
                {t('action.cancel')}
              </Button>
            </div>
          </div>
        ) : sites.length === 0 ? (
          <p className="py-2 text-sm text-muted-foreground">
            {t('msg.no_visited_sites')}
          </p>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ul ref={historyList} className="flex flex-col gap-0.5">
              {sites.map(site => {
                const isEditing = editingUrl === site.url;
                const isMenuOpen = menuUrl === site.url;
                return (
                  <li key={site.url} data-visited-url={site.url} className="relative">
                    {isMenuOpen && (
                      <div className="fixed inset-0 z-10" onClick={() => setMenuUrl(null)} />
                    )}
                    <div className="relative z-20 flex items-start gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-muted">
                      <div className="relative mt-0.5 h-4 w-4 flex-shrink-0">
                        <Globe className="h-4 w-4 text-muted-foreground/60" />
                        {faviconUrl(site.url) && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={faviconUrl(site.url)}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="absolute inset-0 h-4 w-4 rounded-sm"
                            onError={(e) => { e.currentTarget.style.display = 'none'; }}
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <input
                            autoFocus
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitRename(site.url);
                              if (e.key === 'Escape') setEditingUrl(null);
                            }}
                            onBlur={() => commitRename(site.url)}
                            placeholder={t('placeholder.enter_title')}
                            className="w-full rounded border border-primary bg-background px-1.5 py-0.5 text-sm outline-none"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setMenuUrl(null);
                              onOpenChange(false);
                              onLoad(site.url);
                            }}
                            title={site.url}
                            className="block w-full truncate text-left text-sm text-foreground"
                          >
                            {site.title}
                          </button>
                        )}
                        {!isEditing && showTranslation && titleTranslations?.[site.title] && (
                          <span className="block truncate text-xs text-primary/80 dark:text-highlight-foreground dark:opacity-80">
                            {titleTranslations[site.title]}
                          </span>
                        )}
                        {!isEditing && site.visitedAt > 0 && (
                          <span className="block truncate text-xs text-muted-foreground">
                            {formatVisitedDate(site.visitedAt)}
                          </span>
                        )}
                      </div>
                      {!isEditing && (
                        <button
                          type="button"
                          onClick={() => setMenuUrl(isMenuOpen ? null : site.url)}
                          aria-label={t('action.more')}
                          className="flex-shrink-0 rounded p-1 text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>
                      )}
                      {isMenuOpen && !isEditing && (
                        <div className="absolute right-2 top-8 z-30 w-36 overflow-hidden rounded-lg border border-border bg-card shadow-lg">
                          <button
                            type="button"
                            onClick={() => {
                              setMenuUrl(null);
                              setEditingUrl(site.url);
                              setEditValue(site.title || site.url);
                            }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-muted"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            {t('action.rename')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuUrl(null);
                              onDelete(site.url);
                            }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-sm text-destructive hover:bg-muted"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {t('action.delete')}
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
