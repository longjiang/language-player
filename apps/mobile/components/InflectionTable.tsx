import React, { useEffect, useState } from 'react';
import { View, Text, ActivityIndicator, Pressable } from 'react-native';
import { useInflection } from '@langplayer/api-client';
import type { InflectedForm } from '@langplayer/shared';
import { impliesNoInflection, spanishConjugations, SPANISH_MOODS, type SpanishMood } from '@langplayer/utils';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { localizedError } from '@/lib/errors';
import { splitInflectionColumns } from '@/lib/inflection-columns';
import { ICON_MUTED } from '@/lib/theme-colors';

/** ISO 639-1 → ISO 639-3 mappings for languages with inflection support. */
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
  /** When true, removes outer card styling and hides the title (for use inside a scroll section). */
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
  const { isSm } = useResponsive();
  const [mood, setMood] = useState<SpanishMood>('Indicativo');
  const [forms, setForms] = useState<InflectedForm[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const iso639_3 = ISO_639_1_TO_3[l2Code];
  const isSupported = iso639_3 != null;
  // pattern conjugates whatever it is handed, so a known noun/adjective entry
  // would show a table of invented verbs (Haus → hausen, ARCH-038).
  const fabricated = impliesNoInflection(l2Code, partOfSpeech);

  useEffect(() => {
    if (!isSupported || fabricated || !head) return;

    let cancelled = false;
    setMood('Indicativo');
    setLoading(true);
    setError(null);

    let promise: Promise<InflectedForm[]>;

    if (JP_LANGS.has(l2Code)) {
      promise = inflection.japanese(head, partOfSpeech ?? undefined);
    } else if (KO_LANGS.has(l2Code)) {
      promise = inflection.korean(head);
    } else if (PATTERN_LANGS.has(l2Code)) {
      promise = inflection.pattern(head, iso639_3);
    } else if (PYMORPHY_LANGS.has(l2Code)) {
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
          setError(localizedError(t, err, 'error.general'));
          setLoading(false);
        }
      });

    return () => { cancelled = true; };
  }, [head, l2Code, partOfSpeech, fabricated]);

  // ── Don't render if language has no inflection, or the entry is not a verb
  //    in a verb-only engine ──
  if (!isSupported || fabricated) return null;

  // ── Loading ──
  if (loading) {
    return (
      <View className={embedded ? 'py-4' : 'my-3 rounded-lg border border-border bg-card p-4'}>
        <ActivityIndicator size="small" color={ICON_MUTED} />
      </View>
    );
  }

  // ── Error ──
  if (error) {
    return (
      <View className={embedded
        ? 'py-2'
        : 'my-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4'
      }>
        <Text className="text-sm text-destructive">{error}</Text>
      </View>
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
    <View className={embedded ? '' : 'my-3 rounded-lg border border-border bg-card p-4'}>
      {!embedded && (
        <Text className="mb-3 text-base font-semibold text-foreground">{t('title.conjugations')}</Text>
      )}

      {availableMoods.length > 1 && <View className="mb-2 flex-row flex-wrap gap-1">
        {availableMoods.map(key => <Pressable key={key} accessibilityRole="tab" accessibilityState={{selected: key === selectedMood}}
          onPress={() => setMood(key)} className={key === selectedMood ? 'rounded-md bg-highlight px-3 py-2' : 'rounded-md bg-muted px-3 py-2'}>
          <Text className={key === selectedMood ? 'text-xs text-highlight-foreground' : 'text-xs text-muted-foreground'}>{key}</Text>
        </Pressable>)}
      </View>}
      {tableNames.map((table) => {
        const group = groups[table];
        if (!group || group.length === 0) return null;

        // "head" table: show the base form prominently (unlike Next.js which hides it).
        // Mobile screens benefit from seeing the dictionary form for orientation.
        if (table === 'head') {
          return (
            <View key="head" className="mb-3 rounded-lg bg-primary/5 px-4 py-3">
              <Text className="text-xs font-medium text-primary">{t('label.dictionary_form')}</Text>
              <Text className="mt-1 text-lg font-bold text-foreground">{group[0]!.form}</Text>
            </View>
          );
        }

        const columns = splitInflectionColumns(group, isSm);

        return (
          <View key={table} className="mb-3 overflow-hidden rounded-lg border border-border bg-card">
            <View className="bg-muted/50 px-4 py-2">
              <Text className="text-sm font-medium text-muted-foreground">
                {tableLabel(table)}
              </Text>
            </View>
            <View className={columns.length > 1 ? 'flex-row gap-4' : ''}>
              {columns.map((column, ci) => (
                <View
                  key={ci}
                  className={`divide-y divide-border ${columns.length > 1 ? 'min-w-0 flex-1' : ''}`}
                >
                  {column.map((f, i) => (
                    <View
                      key={i}
                      className="flex-row items-center justify-between px-4 py-2"
                    >
                      <Text className="text-sm text-muted-foreground">{f.field}</Text>
                      <Text className="text-sm font-medium text-foreground">{f.form}</Text>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}
