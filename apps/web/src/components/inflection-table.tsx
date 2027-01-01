'use client';
import { useReviewPanel } from '@/lib/review-bridge';

import { useEffect, useState } from 'react';
import { useInflection } from '@langplayer/api-client';
import { isInflectable, type InflectedForm } from '@langplayer/shared';
import { impliesNoInflection, spanishConjugations, SPANISH_MOODS, type SpanishMood } from '@langplayer/utils';
import { Loader2 } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { useGlyphLang } from '@/hooks/use-glyph-lang';
import { baseCode } from '@/lib/language-data';

/** ISO 639-1 → ISO 639-3 mappings for languages with inflection support.
 *  Membership is decided by @langplayer/shared's isInflectable(). */
const ISO_639_1_TO_3: Record<string, string> = {
  ja: 'jpn',
  ko: 'kor',
  en: 'eng',
  de: 'deu',
  it: 'ita',
  es: 'spa',
  fr: 'fra',
  nl: 'nld',
  ru: 'rus',
  uk: 'ukr',
};

/** Languages that use the Japanese inflector. */
const JP_LANGS = new Set(['ja']);
/** Languages that use the Korean inflector. */
const KO_LANGS = new Set(['ko']);
/** Languages that use the pattern library inflector. */
const PATTERN_LANGS = new Set(['en', 'de', 'it', 'es', 'fr', 'nl']);
/** Languages that use pymorphy2. */
const PYMORPHY_LANGS = new Set(['ru', 'uk']);

interface InflectionTableProps {
  /** The dictionary-form headword to inflect. */
  head: string;
  /** ISO 639-1 language code of the target language. */
  l2Code: string;
  /**
   * The entry's part of speech (EDICT tags like "v1,vt" for Japanese,
   * "verb"/"noun" for pattern languages). Japanese uses it as the inflector's
   * `verb_type`; pattern languages use it to suppress a fabricated paradigm
   * for a non-verb. See ARCH-038.
   */
  partOfSpeech?: string | null;
  /** When true, removes outer border/shadow and hides the title (for use inside a TabbedPanel). */
  embedded?: boolean;
}

/**
 * Fetches and displays a language's inflection/conjugation table.
 *
 * Supported languages:
 *   Japanese (godan/ichidan verbs + i-adj), Korean (all 6 irregular types),
 *   English, German, Italian, Spanish, French, Dutch (pattern library),
 *   Russian, Ukrainian (pymorphy2).
 *
 * Renders nothing if the language has no inflection support
 * (e.g., Chinese, Vietnamese, Thai).
 */
export function InflectionTable({ head, l2Code, partOfSpeech, embedded = false }: InflectionTableProps) {
  const inflection = useInflection();
  const t = useT();
  const glyphLang = useGlyphLang(l2Code);
  const [mood, setMood] = useState<SpanishMood>('Indicativo');
  const [forms, setForms] = useState<InflectedForm[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const iso639_3 = ISO_639_1_TO_3[baseCode(l2Code)];
  const isSupported = isInflectable(l2Code) && iso639_3 != null;
  // pattern conjugates whatever it is handed, so a known noun/adjective entry
  // would show a table of invented verbs (Haus → hausen, ARCH-038).
  const fabricated = impliesNoInflection(l2Code, partOfSpeech);

  useEffect(() => {
    if (!isSupported || fabricated || !head) return;

    let cancelled = false;
    setForms(null);
    setMood('Indicativo');
    setLoading(true);
    setError(null);

    let promise: Promise<InflectedForm[]>;
    const base = baseCode(l2Code);

    if (JP_LANGS.has(base)) {
      promise = inflection.japanese(head, partOfSpeech ?? undefined);
    } else if (KO_LANGS.has(base)) {
      promise = inflection.korean(head);
    } else if (PATTERN_LANGS.has(base)) {
      promise = inflection.pattern(head, iso639_3);
    } else if (PYMORPHY_LANGS.has(base)) {
      promise = inflection.pymorphy(head, iso639_3);
    } else {
      setLoading(false);
      return;
    }

    promise
      .then((data) => {
        if (!cancelled) {
          setForms(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.message ?? 'Failed to load inflections');
          setLoading(false);
        }
      });

    return () => { cancelled = true; };
  }, [head, l2Code, partOfSpeech, fabricated]);

  // ── Don't render if language has no inflection, or the entry is not a verb
  //    in a verb-only engine ──
  useReviewPanel('inflections', {
    state: () => ({
      head, loading, failed: !!error,
      rows: isSupported && !fabricated && !loading && !error && forms && forms.length > 1
        ? forms.map(({ table, field, form }) => ({ table, field, form })) : null,
    }),
    act: () => false,
  });
  if (!isSupported || fabricated) return null;

  // ── Loading ──
  if (loading) {
    return (
      <div className={embedded ? 'flex justify-center' : 'rounded-lg border border-border bg-card p-4'}>
        <div className="flex justify-center py-4">
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        </div>
      </div>
    );
  }

  // ── Error ──
  if (error) {
    return (
      <div className={embedded
        ? 'text-sm text-red-700 dark:text-red-300'
        : 'rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300'
      }>
        {error}
      </div>
    );
  }

  // ── No data ──
  if (!forms || forms.length <= 1) return null;

  // ── Group by table ──
  const moods = l2Code.split('-')[0] === 'es' ? spanishConjugations(forms) : undefined;
  const availableMoods = moods ? SPANISH_MOODS.filter(key => moods[key].length > 0) : [];
  const selectedMood = availableMoods.includes(mood) ? mood : availableMoods[0];
  const groups: Record<string, InflectedForm[]> = {};
  for (const f of moods && selectedMood ? moods[selectedMood] : forms) {
    const key = f.table;
    if (!groups[key]) groups[key] = [];
    groups[key]!.push(f);
  }

  // Move "head" group to the top
  const tableNames = Object.keys(groups);
  const headIdx = tableNames.indexOf('head');
  if (headIdx > 0) {
    tableNames.splice(headIdx, 1);
    tableNames.unshift('head');
  }

  // ── Map table names to translated labels ──
  const tableLabel = (name: string): string => {
    const map: Record<string, string> = {
      conjugation: t('label.conjugation'),
    };
    return map[name] ?? name;
  };

  // ── Render ──
  return (
    <section className={embedded ? 'space-y-4' : 'space-y-4 rounded-lg border border-border bg-card p-4'}>
      {!embedded && <h2 className="text-base font-semibold">{t('title.conjugations')}</h2>}

      {availableMoods.length > 1 && <div role="tablist" className="flex flex-wrap gap-1">
        {availableMoods.map(key => <button key={key} role="tab" type="button" aria-selected={key === selectedMood} onClick={() => setMood(key)}
          className="rounded-md bg-muted px-3 py-2 text-xs aria-selected:bg-highlight aria-selected:text-highlight-foreground">{key}</button>)}
      </div>}
      <div className="space-y-4">
        {tableNames.map((table) => {
        const group = groups[table];
        if (!group || group.length === 0) return null;

        // "head" table: render inline, not as a grid
        if (table === 'head') {
          return null;
        }

        return (
          <div key={table} className="rounded-lg border border-border bg-card overflow-hidden">
            <div className="bg-muted/50 px-4 py-2">
              <h3 className="text-sm font-medium text-muted-foreground">
                {tableLabel(table)}
              </h3>
            </div>
            <div className="divide-y divide-border sm:columns-2">
              {group.map((f, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between px-4 py-2 text-sm hover:bg-muted/20 transition-colors break-inside-avoid-column"
                >
                  <span className="text-muted-foreground">{f.field}</span>
                  <span className="font-medium" lang={glyphLang}>
                    {f.form}
                  </span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
      </div>
    </section>
  );
}
