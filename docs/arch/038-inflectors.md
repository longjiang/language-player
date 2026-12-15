# Inflectors — Forward Form Generation and the `/inflect-*` Endpoints

## Metadata

- **Arch ID**: ARCH-038
- **Feature**: The four backend inflectors (`inflect_pattern`, `inflect_pymorphy`, `inflect_japanese`, `inflect_korean`), their shared `/inflect-*` contract, their consumers, and their known failure modes
- **Type**: as-built
- **Status**: accepted
- **Created**: 2026-12-11
- **Last Updated**: 2026-12-14
- **ROADMAP Phase**: Phase 9 — Backend Consolidation (cross-cutting NLP; dictionary-visible)
- **Scope**: Flask backend (`zerotohero-python-server/`), Next.js Web (`apps/web/`), React Native Mobile (`apps/mobile/`). Classic (Nuxt) and the archived GO app are reference only.
- **See also**:
  - [SPEC-109 — Subs Search Forms Filter](../specs/109-subs-search-forms-filter.md) — the main consumer: "Conjugations" is one of the form groups sent to `/subs-search`
  - [SPEC-139 — Server Lemma Validation and Multi-Analysis Corrections](../specs/139-lemma-validation-and-multi-analysis.md) — the inverse direction (surface → lemma) and why inflectors are **not** a validity lexicon
  - [ARCH-003 — Python Backend Architecture Reference](003-python-backend-architecture.md) — blueprint/route layout this doc plugs into
  - [ARCH-007 — Next.js Dictionary Architecture](007-nextjs-dictionary-architecture.md) — the dictionary entry surfaces that render inflection tables
  - [ARCH-034 — Video Lemmatization Cache](034-video-lemmatization-cache.md) and [SPEC-037 — Two-Tier Remote Cache](../specs/037-two-tier-remote-cache-offload.md) — the cache layer the inflectors write into
  - [ARCH-016 — Server Tokenization](016-server-tokenization.md), [ARCH-017 — Tokenization Batch Lookup](017-tokenization-batch-lookup-pipeline.md) — the pipeline that produces the lemmas inflectors take as input
  - [ADR-0018 — Tokenizer: Prefer Simplemma over spaCy](../adr/0018-tokenizer-prefer-simplemma-over-spacy.md)
  - Source: [`inflect_pattern.py`](../../zerotohero-python-server/inflect_pattern.py), [`inflect_pymorphy.py`](../../zerotohero-python-server/inflect_pymorphy.py), [`inflect_japanese.py`](../../zerotohero-python-server/inflect_japanese.py), [`inflect_korean.py`](../../zerotohero-python-server/inflect_korean.py), [`routes/text_routes.py`](../../zerotohero-python-server/routes/text_routes.py)

---

## Overview

The four inflectors answer one question: **given this dictionary headword, which
surface forms does it generate?** They exist so the dictionary can show a learner
a conjugation table, and so search/highlighting can find the word in the forms it
actually takes in subtitle text.

The contract is uniform. The engines behind it are not.

```
/dictionary/entry  ──►  head (lemma)  ──►  /inflect-*  ──►  [{ table, field, form }]
                                                              │
                                     ┌────────────────────────┴───────────────────┐
                                     ▼                                            ▼
                        Conjugations tab (display)                  forms filter → /subs-search
                        groups rows by `table`,                      takes only `form`, prunes
                        label is `field`                             substrings (SPEC-109)
```

Two properties matter more than any implementation detail:

1. **They are forward generators: `lemma → forms`.** Nothing in the stack calls
   them with a surface form to get a lemma back. That direction belongs to the
   tokenizers and lemmatizers ([ARCH-016](016-server-tokenization.md),
   [ARCH-017](017-tokenization-batch-lookup-pipeline.md)), and to the correction
   layer proposed in [SPEC-139](../specs/139-lemma-validation-and-multi-analysis.md).
2. **Generated is not attested.** An inflector will happily conjugate a noun, a
   non-word, or the empty string. Its output is a hypothesis about morphology,
   never evidence that a form is a real word — which is exactly why
   [SPEC-139](../specs/139-lemma-validation-and-multi-analysis.md) keeps the
   lexicon as the validity authority and uses inflectors only as a cross-check.

The single most important thing to understand when reading the code: `table` and
`field` **do not mean the same thing in each engine**, and only Japanese/Korean
produce the `head` / `conjugation` vocabulary the UI knows how to translate.

| Inflector | Languages | `table` means | `field` means |
|---|---|---|---|
| `inflect_pattern` | en, de, es, fr, it, nl | tense (`INFINITIVE`, `PRESENT`, `PAST`, `FUTURE`, `CONDITIONAL`) | `person_number_mood`, e.g. `3_SG_INDICATIVE` |
| `inflect_pymorphy` | ru, uk | POS tag (`INFN`, `VERB`, `GRND`, `PRTF`, `NOUN`, …) | Russian tag description, e.g. `ГЛ,несов,неперех ед,1л,наст,изъяв` |
| `inflect_japanese` | ja | `head`, then `conjugation` | form name, e.g. `te form`, `past tense` |
| `inflect_korean` | ko | `head`, then `conjugation` | form name, e.g. `declarative present informal high` |

---

## Context

Three historical layers are visible in today's code, and each explains a quirk:

1. **Japanese and Korean were browser libraries first.** Classic conjugated
   client-side in Web Workers (`zerotohero-nuxt/static/vendor/jp-conjugations/jp-conjugations.js`
   and `.../korean_conjugation/html/korean/conjugator.js`). The Python modules are
   direct ports — same suffix tables, same merge rules, same irregular-verb
   detection — moved server-side so web and mobile share one implementation and a
   phone doesn't have to ship the tables.
2. **European languages and Russian were always server-side.** `pattern` ships a
   verb lexicon; `pymorphy2` is a Python package. Classic's
   `static/js/inflectors/pattern-inflector.js` and `pymorphy-inflector.js` already
   called Flask.
3. **The route layer was refactored after those clients were written.** The
   original routes were declared in `app.py` and took the lemma as `lemma=`
   (see `git show 0ad7283:app.py`); the blueprint refactor
   (`ec0cf77 chore(refactor): separate routes into different files`) replaced
   them with `register_text_endpoint`, which reads `text=`. The current Python
   accepts only `text`. Classic's two Web Workers still send `lemma=`, so against
   this backend they receive an empty lemma — `pattern` returns an English "have"
   paradigm and `pymorphy2` a single `НЕИЗВ` row. Classic is reference-only and
   being retired; the note matters because a missing conjugation table in Classic
   is a client/route mismatch, not an inflector defect.

Today's consumers are the Conjugations tab, the subs-search forms filter
(SPEC-109), saved-word form lists, and highlight sets. None of them needs
attestation, which is why a generator is sufficient.

---

## The Contract

### Routes

| Route | Module entry point | Languages | `lang` handling | Extra |
|---|---|---|---|---|
| `GET /inflect-pattern` | `inflect_pattern.inflect(lemma, lang)` | en, de, es, fr, it, nl | 639-1 **or** 639-3 — normalized ([`inflect_pattern.py:354`](../../zerotohero-python-server/inflect_pattern.py)) | — |
| `GET /inflect-pymorphy` | `inflect_pymorphy.inflect(lemma, lang)` | ru, uk | 639-1 **or** 639-3 — normalized to the pymorphy code; anything else raises | — |
| `GET /inflect-korean` | `inflect_korean.inflect(lemma, lang)` | ko | ignored (always Korean) | — |
| `GET /inflect-japanese` | `inflect_japanese.inflect(lemma, lang, verb_type)` | ja | ignored (always Japanese) | `verb_type` = the entry's EDICT/JMdict tag (`v1,vt`, `v5r,vt`, `v5k-s,vi`, …) |

Registration: [`routes/text_routes.py:100`](../../zerotohero-python-server/routes/text_routes.py)
(three via `register_text_endpoint`, Japanese via a custom handler at line 105
because it takes `verb_type`). All four are **GET-only** — the helper is called
with `methods=('GET',)`.

The query parameter is `text`. There is no `lemma` parameter and no POST body
parsing for these routes ([`text_routes.py:88-98`](../../zerotohero-python-server/routes/text_routes.py)).

There is **no Next.js proxy** for these endpoints — clients call Flask directly
(`apps/web/src/lib/api-url.ts`), unlike auth and video routes.

These routes carry **no rate limit**: `Flask-Limiter` is initialized in
[`app.py:143`](../../zerotohero-python-server/app.py) with no default limits, and
no `/inflect-*` route declares one.

### Response shape

One shape for all four engines — `InflectedForm` in
[`packages/shared/src/types.ts:806`](../../packages/shared/src/types.ts):

```ts
{ table: string; field: string; form: string }
```

The shape is not as rigid in practice as the type suggests:

| Behaviour | Where | What a consumer sees |
|---|---|---|
| Unsupported language | `inflect_pattern` returns a **row**, not an error status | HTTP 200 + `{table: 'error', field: 'error', form: 'Unsupported language'}` |
| Slot pattern could not fill | `conjugate()` raised `StopIteration` | a row with `form: null` (e.g. English `cat` → `PAST` / `None`) |
| Slot has no person/number/mood | `field` is built from empty parts | the literal string `"None"` (the pattern infinitive row) |
| Nothing to conjugate | Japanese/Korean non-verb | a single `{table: 'head', field: 'head', form: lemma}` row |
| Empty or whitespace lemma | the guard at the top of each `inflect()` | `[]`, HTTP 200 (see [Resolved](#resolved-2026-12-11)) |

Consumers therefore filter by hand: both `useInflectedSearchTerms` hooks drop
`table === 'error'`, the string `'Unsupported language'`, empty and one-character
forms, and forms identical to the head
([`apps/web/src/hooks/use-inflected-search-terms.ts:142-153`](../../apps/web/src/hooks/use-inflected-search-terms.ts)).

### Row counts

Row count is a property of the **engine**, not of the word:

| Inflector | Rows for a normal case | Notes |
|---|---|---|
| pattern | fixed per language: en 12, de 30, es 13, fr 48, it 50, nl 15 | the same count for a verb, a noun, and `''` |
| pymorphy | one row per form in the parsed lexeme: `идти` 71, `книга` 13 | varies by POS and paradigm size |
| japanese | 1 head + up to 44 conjugations — `動く` 45, ichidan verbs 44 | empty-suffix slots are skipped |
| korean | 1 head + up to 35 — `먹다` 36 | only for `다`-final lemmas |

No consumer should assume a canonical row set: the forms dialog counts
`inflectedTerms.length`, and the table renders whatever groups arrive.

### Client wrapper

`useInflection()` in
[`packages/api-client/src/inflection.ts`](../../packages/api-client/src/inflection.ts)
is the typed entry point — `japanese(lemma, verbType?)`, `korean(lemma)`,
`pattern(lemma, iso639_3)`, `pymorphy(lemma, iso639_3)` — returning
`Promise<InflectedForm[]>`. It is a thin `apiClient.get` wrapper; note that it
takes **ISO 639-3** for pattern/pymorphy while the hand-built URLs in the forms
hooks pass 639-1. Both flavours are accepted since the normalization described in
[Resolved](#resolved-2026-12-11), but new callers should prefer the shared
`inflectionQuery()` helper over a hand-built URL.

---

## Engine: `pattern` (en, de, es, fr, it, nl)

[`inflect_pattern.py`](../../zerotohero-python-server/inflect_pattern.py) is a
**configuration** over the `pattern` NLP library, not a conjugator of its own.

`pattern_inflections` (line 6) maps a two-letter code to a module name and a
`verb_forms` grid:

```python
'en': {
    'module': 'pattern.en',
    'verb_forms': {
        'PRESENT': {
            (3, 'SG', 'INDICATIVE', 'IMPERFECTIVE'): ('he is', 'VBZ'),
            ...
        },
    },
}
```

How the grid is consumed ([`inflect_pattern.py:305`](../../zerotohero-python-server/inflect_pattern.py)):

1. Look up the language; an unknown code returns the `error` row.
2. Import the language module (`pattern.en`, `pattern.de`, …).
3. For every `(table, key)` in the grid, unpack `(person, number, mood, aspect)`
   and call `conjugate(lemma, tense=eval(tense.upper()), person=…,
   number=eval(number.upper()), mood=eval(mood.upper()), aspect=…)`. A
   structured block (`{"tense": ..., "forms": ..., "field": ...}`) lets the
   table label differ from the pattern tense constant (e.g.
   `PRESENT SUBJUNCTIVE` → `tense=PRESENT`) and optionally fixes a row label
   for a non-personal form (Spanish `PARTICIPLE` / `PAST`); legacy blocks use
   their key for both table and tense.

Two consequences fall out of that design:

- **The dictionary values are ignored.** The English config stores example
  strings like `('he is', 'VBZ')` for the 3rd-person singular; only the key is
  used. The values are documentation, and the `'VB'`/`'VBZ'` tags are never
  emitted.
- **Every configured slot is requested for every lemma.** The grid is
  language-shaped, not word-shaped, so a noun gets a verb paradigm:
  `Haus` → `hausen`, `hause`, `haust`; `cat` → `catting`, `catted`. The engine
  has no POS input, so the UI does the gating — see
  [POS gating](#pos-gating-pattern-languages-only).

`pattern` 3.6 (the `patternfork-nosql` pin) ends its lexicon `_read()` generator
with `raise StopIteration`, which Python ≥3.7 converts to `RuntimeError` under
PEP 479 the first time a language's verb lexicon loads lazily. The module
monkeypatches `pattern.text._read` with a list-returning equivalent at import
([`inflect_pattern.py:253-303`](../../zerotohero-python-server/inflect_pattern.py)),
guarded by a `_pep479_patched` flag so repeated imports are inert. Upstream is
unmaintained, so the patch lives here rather than in a dependency fork.

Language coverage is deliberately partial — this is the fact
[SPEC-139](../specs/139-lemma-validation-and-multi-analysis.md) leans on:

| Language | Slots configured | Rows | Consequence |
|---|---|---|---|
| en | INFINITIVE 1 + PRESENT 5 + PAST 6 | 12 | no future; participles come from the two `PROGRESSIVE` slots (`going` / `gone`) |
| es | INFINITIVE **empty** + PRESENT 7 + PAST 6 + PRETERITE 6 + FUTURE 6 + CONDITIONAL 6 + PRESENT SUBJUNCTIVE 6 + IMPERFECT SUBJUNCTIVE 6 + IMPERATIVE 2 + PARTICIPLE 1 | 46 | present/past imperfect indicative, preterite, future, conditional, present and imperfect subjunctive, 2sg/2pl imperative, gerund (`siendo`) and masculine singular past participle (`sido`); no compound/perfect tenses and no gendered participle (`disecada`), so some participle forms still cannot be generated |
| de | INFINITIVE 1 + PRESENT 16 + PAST 13, including imperative and subjunctive | 30 | participles yes (`machend` / `gemacht`), but no inflected or feminine forms (`gemachte`) |
| fr | INFINITIVE 1 + PRESENT 22 + PAST 19 + FUTURE 6 (its conditional forms live in PRESENT as a `CONDITIONAL` mood) | 48 | future, conditional and participles |
| it | INFINITIVE 1 + PRESENT 18 + PAST 19 + FUTURE 6 + CONDITIONAL 6 | 50 | the largest grid of the six |
| nl | INFINITIVE 1 + PRESENT 7 + PAST 7, indicative only | 15 | present/past plus participles, no future |

The row counts are not affected by the lemma: `inflect('', lang)` returns the same
12/30/46/48/50/15 rows as a real verb. The two `PROGRESSIVE` rows are the
participle slots — `PRESENT/PROGRESSIVE` yields the present participle (`going`,
`machend`) and `PAST/PROGRESSIVE` the past participle (`gone`, `gemacht`).
Spanish configures both, but pattern returns only the masculine singular
participle (`disecado`), not the feminine `disecada`.

`lang` normalization tries the 639-1 dictionary first and falls back to a
639-3 → 639-1 map, so `lang=deu` and `lang=de` both work; an unknown code falls
through to the `error` row rather than raising.

---

## Engine: `pymorphy2` (ru, uk)

[`inflect_pymorphy.py`](../../zerotohero-python-server/inflect_pymorphy.py) is
the simplest and the most complete: 72 lines, no tables.

```python
morph = pymorphy2.MorphAnalyzer(lang='ru' | 'uk')
parsed = morph.parse(lemma)[0]
for form in parsed.lexeme:
    {'table': form.tag.POS, 'field': form.tag.cyr_repr, 'form': form.word}
```

- **All POS, all forms.** Nouns decline (`книга` → 13 case/number forms), verbs
  conjugate (`идти` → 71 forms including `INFN`, `VERB`, `GRND`, `PRTF`). This is
  the only inflector that returns non-verb paradigms, which is why Russian and
  Ukrainian get a useful Conjugations tab for any headword.
- **`table` is the POS tag** (`INFN`, `VERB`, `GRND`, `PRTF`, `NOUN`, …) and
  `field` is the full grammatical description in Russian. The UI's label map only
  translates `conjugation`, so Russian headers render as raw POS tags and the
  field column as Cyrillic tag text — correct, but untranslated.
- **`parse(lemma)[0]`** takes the first of pymorphy's ordered parses, so an
  ambiguous spelling gets one POS's lexeme, not a union.
- **The analyzer is constructed per request** (`get_pymorphy_instance`, line 13;
  `pymorphy2` is imported lazily to keep server startup fast). Measured locally:
  ~40 ms for a warm analyzer, ~45 ms for the parse.
- **`lang` accepts both ISO flavours.** `_canonical_lang()` resolves `ru`/`uk`
  and `rus`/`ukr` to the same language, and the cache key is always the
  canonical 639-3, so the Conjugations tab (639-3) and the forms filter (639-1)
  share entries. A genuinely unsupported code still raises
  `NotImplementedError`. Before 2026-12-11 the wrapper accepted 639-3 only,
  which silently disabled conjugations in the forms filter for ru/uk — see
  [Resolved](#resolved-2026-12-11).

---

## Engine: Japanese

[`inflect_japanese.py`](../../zerotohero-python-server/inflect_japanese.py) is a
**suffix table** over a 10-column verb-type system.

- `_VERB_ENDINGS` (line 16) is `["う","く","ぐ","す","つ","む","ぶ","ぬ","る","る"]`:
  indices 0–8 are godan (五段) rows keyed by final kana, index 9 is ichidan (一段).
- `_CONJUGATION_FORMS` (line 25) holds **45 named rows**, each a list of 10
  suffixes — one per verb type. An empty string means "not applicable"
  (`conjunctive` and `short potential` have none for ichidan; `advisory` is empty
  for every type but ichidan's `よ`).
- `_get_verb_type_index()` (line 95) returns the row index and the stem — the lemma
  minus its last character. `conjugate()` (line 122) then emits `stem + suffix` for
  every non-empty suffix. Irregulars are hardcoded outside the table: `する`
  (`_conjugate_suru`, line 157) and `来る`/`くる` (`_conjugate_kuru`, line 208).
- `inflect()` (line 259) prepends a `head` row and emits `1 + N` rows, tagging
  every conjugation `table: "conjugation"`.
- **Verb class comes from the dictionary, then from the form.**
  `_resolve_verb_class()` returns `(index, is_iku)` in this order of authority:
  1. an EDICT/JMdict tag in `verb_type` — the entry's `part_of_speech`, which the
     clients pass (`inflectionQuery()` in
     [`search-terms.ts`](../../packages/utils/src/search-terms.ts));
  2. a non-verb tag (`n`, `adj-i`, `adv`, `exp`, …) → index `-1`, so only the
     head row is returned (`ナウマン象` → 1 row) and the UI hides the panel;
  3. inference from the dictionary form — **`-eru` stems are ichidan** unless the
     lemma is one of the nine godan exceptions (蹴る, 滑る, 焦る, 湿る, 練る,
     茂る, 照る, 蘇る, 翻る); everything else is classified by its final kana.

  `-iru` stems stay godan when untagged (切る vs 見る is genuinely ambiguous), so
  the tag is the reliable source there.
- **EDICT tags map straight onto the columns**: `v1`/`v1-s` → 9 (ichidan),
  `v5u`, `v5k`, `v5g`, `v5s`, `v5t`, `v5m`, `v5b`, `v5n`, `v5r` → 0–8 (godan),
  `v5k-s` → 1 with the 行く flag.
- **行く is the one irregular く-verb.** It conjugates on the く column but its
  て/た family is って/った (行って, 行った, 行っている, 行っとく). Every affected
  suffix is the い-initial one, so `conjugate()` substitutes a leading `い` for
  `っ` instead of carrying a second hardcoded table. The flag comes from the
  `v5k-s` tag or from the lemma (`行く`, `いく`); the ゆく reading is only
  irregular when its tag says so.
- **The cache key is the resolved class**, `f"{lemma}|{index}"` (plus `|iku`),
  under inflector name `japanese`, lang `jpn`. Keying on the resolved index
  rather than the raw argument means a word reached with and without a tag
  shares one entry, and the pre-2026-12 godan entries for る-verbs are never
  read again. Tags are listed in EDICT's `part_of_speech` column, e.g.
  食べる `v1,vt`, 作る `v5r,vt`, 行く `v5k-s,vi`.
- **Adjective support exists but is unreachable.** `conjugate_adjective()` (line
  325) and `inflect_adjective()` (line 344) implement い-adjective forms, but no
  route imports them: `/inflect-japanese` calls `inflect()` only, and
  `inflect_adjective` has no caller anywhere in the backend.

The tables are a faithful port of Classic's `jp-conjugations.js`: comparing all 45
entries as `(name, suffixes)` sets, the only differences are three disambiguating
renames (`polite affirmative` → `polite affirmative (past)`, plus `plain negative
(past)` and `polite negative (past)`), because Classic reused the present-tense
names for the same-index past rows.

---

## Engine: Korean

[`inflect_korean.py`](../../zerotohero-python-server/inflect_korean.py) is
**rule-based over Hangul jamo**, ported from Classic's `conjugator.js`.

- Hangul syllables are decomposed into lead / vowel / padchim
  (`_is_hangeul`, `_lead`, `_vowel`, `_padchim`, `_join`). All of it is internal
  Unicode arithmetic; the `jamo` import at line 20 only sets a `_JAMO_AVAILABLE`
  flag that nothing reads, so the module docstring's "Requires: pip install jamo"
  is stale — Korean conjugation works without the package.
- Six irregular classes are detected from the stem: ㅅ (`_is_s_irregular`), ㄹ
  (`_is_l_irregular`), 르 (`_is_l_euh_irregular`), ㅎ (`_is_h_irregular`), ㅂ
  (`_is_p_irregular`), ㄷ (`_is_d_irregular`).
- Concatenation goes through `_merge()` (line 413), which walks an **ordered**
  rule list and takes the first match: padchim borrowing
  (`_no_padchim_rule`), ㄹ+ㅁ coalescence, then a long cascade of vowel
  contractions (ㅐ+ㅓ, ㅡ+ㅓ, ㅜ+ㅓ, ㅗ+ㅏ, …), then 으-insertion, then plain
  concatenation.
- `_CONJUGATION_FORMS` (line 733) registers **35 named forms**: declarative,
  inquisitive, imperative and propositive in the tense × politeness × formality
  combinations actually implemented (future only as declarative; imperative and
  propositive only as present), plus two connectives and a nominalization.
- `conjugate()` (line 786) runs every form and **swallows per-form exceptions**
  (`except Exception: pass`), so a broken rule drops one form instead of failing
  the request. `regular=None` resolves to `False` (apply irregular rules).
- `inflect()` (line 814) prepends the `head` row and only conjugates lemmas ending
  in `다`; anything else returns the head row alone.

---

## Consumers

| Consumer | Direction | Uses | Notes |
|---|---|---|---|
| Conjugations tab — [`inflection-table.tsx`](../../apps/web/src/components/inflection-table.tsx), [`InflectionTable.tsx`](../../apps/mobile/components/InflectionTable.tsx) | display | all three fields | Groups by `table`, labels rows by `field`; hides itself when `forms.length <= 1`; routes to the right engine via `useInflection()`. At ≥640px both platforms show each group's rows in two balanced columns (web `sm:columns-2`; mobile splits column-major into two equal-width columns) and stay single-column below that. |
| Forms filter — [`use-inflected-search-terms.ts`](../../apps/web/src/hooks/use-inflected-search-terms.ts) / [mobile](../../apps/mobile/hooks/use-inflected-search-terms.ts) | search terms | `form` only | Builds `inflectedTerms` for [SPEC-109](../specs/109-subs-search-forms-filter.md); 10 s `AbortController` timeout so `loading` always resolves |
| Search-term pruning — [`packages/utils/src/search-terms.ts`](../../packages/utils/src/search-terms.ts) | search terms | `form` only | `INFLECTION_ENDPOINTS` map (line 121), `inflectionEndpoint()` (line 135), `reduceSearchTerms()`, `buildFormSearchTerms()` |
| Subs search — [`subs-search-results.tsx`](../../apps/web/src/components/video/subs-search-results.tsx) / [mobile](../../apps/mobile/components/video/SubsSearchResults.tsx) | search | group counts | Renders the "Conjugations" checkbox with a per-group term count |
| Save action — [`save-button.tsx`](../../apps/web/src/components/save-button.tsx) | saved data | `form` only | Web fetches all forms on save so every form highlights; mobile's [`SaveButton.tsx`](../../apps/mobile/components/dictionary/SaveButton.tsx) stores only `context.form` — a parity gap |
| Highlighting — [`tokenized-text.tsx:989`](../../apps/web/src/components/tokenized-text.tsx) | highlight set | `form` only | Corpus-discovered surfaces are folded into the `inflected` group via `addExtraForm()` (web only) |

The forms filter deliberately keeps the head **out** of the conjugations group, so
"Conjugations only" really searches conjugated forms without the lemma
(`buildFormSearchTerms` in `packages/utils/src/search-terms.ts`).

### Guards

Two shared switches decide whether a language gets any of this:

- [`packages/shared/src/language-data.ts:147`](../../packages/shared/src/language-data.ts)
  — `INFLECTABLE_LANGUAGES` / `isInflectable()`: `ja, ko, en, de, it, es, fr, nl,
  ru, uk`. Handles BCP 47 (`zh-Hans` → `zh`).
- [`packages/utils/src/search-terms.ts:121`](../../packages/utils/src/search-terms.ts)
  — `INFLECTION_ENDPOINTS` / `inflectionEndpoint()`: the L2 → route map, shared by
  web and mobile so both request the same conjugations.

Everything else — Chinese, Thai, Vietnamese and the other isolating languages, the
remaining ~100 learning languages — has no inflection endpoint and no Conjugations tab.

### POS gating (pattern languages only)

`pattern` fills every configured slot for whatever it is handed, so its table is
only meaningful for verbs. `impliesNoInflection(l2Code, partOfSpeech)` (in
[`search-terms.ts`](../../packages/utils/src/search-terms.ts)) returns true for
a pattern language whose entry POS is **known and not a verb**; the Conjugations
tab, the table component and the forms filter all skip in that case. A missing
POS is treated as unknown and keeps the old behaviour, so an entry without
metadata never loses a valid table.

Only pattern languages are gated:

| Engine | Nouns | Gate |
|---|---|---|
| pattern | fabricated verb paradigm (`Haus` → `hausen`) | yes, on a known non-verb POS |
| pymorphy2 | real declensions (`книга` → 13 case forms) | no — nouns are legitimate |
| japanese / korean | engine returns the head row alone | no — the table hides itself at ≤1 row |

**Duplication to watch:** the ISO 639-1 → 639-3 table needed for the
pattern/pymorphy calls exists three times — `inflection-table.tsx:13`, the mobile
`InflectionTable.tsx:10`, and inline in `save-button.tsx:20` (which also re-declares
its own `INFLECT_ENDPOINTS` instead of importing the shared one). The `lang=ru`
failure below is the other half of the same problem: the shared endpoint map is
keyed by 639-1, and the raw `fetch` call sites pass that 639-1 code straight to an
engine that requires 639-3.

---

## Caching

Every inflector caches through the two-tier store described in
[SPEC-037](../specs/037-two-tier-remote-cache-offload.md), bucket `inflection`:

```python
# utils_cache.py:15
key = f'{inflector_name}/{lang}/{md5(lemma)}'
```

| Inflector | `inflector_name` | `lang` in the key | Lemma component |
|---|---|---|---|
| pattern | `pattern`; `pattern-v2` for es since 2026-12-14 | normalized 639-1 (`en`) | `md5(lemma)` |
| pymorphy | `spacy` (legacy name) | whatever the caller sent (`rus`) | `md5(lemma)` |
| japanese | `japanese` | `jpn` (fixed) | `md5(f"{lemma}|{verb_type or 'godan'}")` |
| korean | `korean` | `kor` (fixed) | `md5(lemma)` |

Read path: local disk → shared host → miss (compute) → local write. Pruning
([`prune_cache.py`](../../zerotohero-python-server/prune_cache.py)) is
size-capped and oldest-first, offloading cold entries to the shared host.

**There is no general engine version in the key.** A corrected paradigm keeps
serving the old output until that entry is aged out or deleted by hand. The
pattern inflector keeps an explicit per-language `pattern_cache_versions`
override; Spanish uses `pattern-v2` because its configured grid changed on
2026-12-14. If you fix a conjugation rule, bump the affected language's version
or plan to purge the affected `cache/inflection/<inflector>/<lang>/`
entries — otherwise only new lemmas get the fix.

The `pymorphy` bucket name `spacy` is a historical leftover (the call site passed
`'spacy'`); it does not share entries with any lemmatizer because the bucket is
`inflection`.

---

## Known Limitations

All entries below were reproduced on 2026-12-11 against the current checkout
(Python 3.10, no server start; the commands are in
[Verification](#verification)).

| # | Symptom | Cause | Blast radius |
|---|---|---|---|
| 1 | Some Korean forms differ from Classic | The Python port diverges from `conjugator.js` on several irregular classes. A 20-verb, 740-row comparison found **9 verbs** with at least one differing form. Python is wrong in most of them: `하다` past `해았어요` (Classic `했어요`), `낫다` `나` (`나아`), `짓다` `져` (`지어`), `그렇다`/`파랗다` `그래아`/`파래아` (`그래`/`파래`), and the nominalization of `살다`/`놀다`/`만들다` as `삼`/`놈`/`만듬` (`삶`/`놂`/`만듦`). One case is a **fix**: `듣다` → `들어요`, where Classic produced `㭤어요` | Korean Conjugations tab and search terms |
| 2 | An unsupported language returns HTTP 200 with an `error` row | `inflect_pattern` treats it as data, deliberately | Any caller that checks only `res.ok` — both forms hooks filter the row; `useInflection()` consumers must too |
| 3 | Japanese い-adjectives (`高い`) get no conjugation | `inflect_adjective()` is implemented but no route calls it | Japanese adjectives |
| 4 | Russian headers/rows render as raw tags (`VERB`, `ГЛ,несов,…`) | `InflectionTable` translates only `conjugation` | Cosmetic, ru/uk only |
| 5 | No rate limiting on any `/inflect-*` route | No default `Flask-Limiter` limits, no per-route limit | Cheap lemmas are cache hits; a cold pymorphy request is ~45 ms of CPU |
| 6 | Spanish has no compound/perfect tenses or gendered past participle | `pattern.es` exposes simple-tense conjugation only; the configured `PROGRESSIVE` past slot returns `-ado/-ido` masculine singular | Spanish Conjugations tab and search terms |

### Resolved (2026-12-11)

- **Russian/Ukrainian forms filter had no conjugations.** The forms hooks
  (`use-inflected-search-terms.ts:134` web, `:63` mobile) and `save-button.tsx:40`
  build the URL by hand and sent ISO 639-1 (`lang=ru`), while
  `get_pymorphy_instance` accepted only `rus`/`ukr`. The call raised, the route
  returned 500, `res.ok` was false, and `inflected` stayed `[]` — so Russian and
  Ukrainian learners searched the head form only. The Conjugations tab was
  unaffected because it sends 639-3 through `useInflection()`.
  **Fix**: `inflect_pymorphy` normalizes either flavour to the pymorphy code and
  keys the cache by canonical 639-3, so all call sites share one entry. Covered
  by `test_inflect_pymorphy_accepts_iso639_1`.

- **Japanese ichidan verbs conjugated as godan.** `食べる` produced 食べります /
  食べらない because `verb_type` was never supplied: the prop existed, no caller
  passed it, and the backend defaulted to godan for every る-verb.
  **Fix**: the entry's EDICT `part_of_speech` now travels to the endpoint as
  `verb_type` (table + both forms hooks), and the backend infers `-eru` stems as
  ichidan when no tag arrives (the save button has no POS). Covered by
  `test_inflect_japanese.py` and the endpoint tests in `test_app.py`.
- **行く took the regular く row** (行いた / 行いて). **Fix**: the `v5k-s` tag and
  the lemma are recognized as the irregular く-verb, whose て/た family is
  って/った.
- **pattern conjugated nouns.** A German noun entry showed a fabricated verb
  paradigm (Haus → hausen) in the Conjugations tab and fed those surfaces to the
  forms filter. **Fix**: `impliesNoInflection()` suppresses the tab, the search
  request and the table for a *known* non-verb POS in a pattern language. An
  unknown POS keeps the old behaviour rather than hiding a valid table.
- **An empty lemma behaved differently per engine**: pattern returned a full
  English "have" paradigm, pymorphy2 a single `НЕИЗВ` row, Korean a head row
  with an empty form, and Japanese raised `IndexError` (HTTP 500). **Fix**:
  every `inflect()` returns `[]` for an empty or whitespace-only lemma, before
  the cache. Covered by
  `test_inflect_endpoints_return_no_forms_for_an_empty_lemma`.

Docstring drift worth knowing (each verified by counting):

- `inflect_japanese`'s module docstring says "44 conjugation forms"; the registry
  holds **45** names.
- `packages/api-client/src/inflection.ts` says Korean has "36 conjugation forms";
  `_CONJUGATION_FORMS` holds **35** (a normal verb returns 36 rows including the
  head).
- [SPEC-139](../specs/139-lemma-validation-and-multi-analysis.md)'s table describes
  Japanese/Korean as "table-driven verb/adjective conjugation" — true of Korean
  (adjectives end in 다), but Japanese adjectives are not exposed by any route
  ([Known limitations](#known-limitations) item 3).

---

## Rules for Changing an Inflector

1. **Adding a language** requires all of: a config entry or module; a route
   (`register_text_endpoint` or a custom handler); the language code in
   `INFLECTABLE_LANGUAGES`; an entry in `INFLECTION_ENDPOINTS`; and the
   639-1 → 639-3 mapping in **both** `InflectionTable` copies. Miss one and the
   language gets no tab, or a tab that always fails.
2. **Never change the `table` values of an existing engine.** They are the UI's
   group keys, they are in cached responses, and consumers key off `head` /
   `conjugation` specifically.
3. **Keep the `{table, field, form}` shape.** `form` is the only field search and
   highlighting use; adding fields is safe, renaming it is not.
4. **Filter failure modes at the call site, not in the engine.** The `error` row
   and `form: null` are part of the contract today; the shared hooks already strip
   them. Keep the empty-lemma guard at the top of every `inflect()` — it is what
   keeps `[]` (not a fabricated paradigm) the answer for no input.
5. **Correcting a conjugation requires a cache purge.** There is no engine version
   in the cache key.
6. **Mind the language-code flavour.** pattern and pymorphy accept both ISO
   flavours; ja/ko ignore it. New callers should reuse `useInflection()` (639-3)
   or `inflectionQuery()` (base code + Japanese `verb_type`), not a hand-built
   URL — the pymorphy mismatch in [Resolved](#resolved-2026-12-11) came from
   exactly that duplication.
7. **The POS gate lives in the UI because the engine has no POS input.** Only
   pattern languages are gated, and only on a *known* non-verb; if the engine
   ever learns to tag, the gate should move next to the conjugation call rather
   than stay duplicated across the tab, the table and the hooks.

---

## Verification

Everything in this document was checked against the checkout, without starting
Flask. The probes that back the non-obvious claims:

```bash
cd zerotohero-python-server
python3.10 -c "
import inflect_japanese as j, inflect_korean as k
print(len(j._CONJUGATION_FORMS), len(k._CONJUGATION_FORMS))   # 45, 35
print(len(j.inflect('動く', cache=False)))                    # 45 rows (godan)
print(len(j.inflect('食べる', cache=False)))                  # 44 rows (-eru ⇒ ichidan)
print(j.inflect('食べる', cache=False)[1])                    # 食べます (polite affirmative)
print(j.inflect('食べる', verb_type='v1,vt', cache=False)[1]) # 食べます (EDICT tag)
print(j.inflect('滑る', cache=False)[1])                      # 滑ります (e-row godan exception)
print([f for f in j.inflect('行く', cache=False) if f['field']=='past tense'])
# [{'table': 'conjugation', 'field': 'past tense', 'form': '行った'}]
print(len(j.inflect('猫', verb_type='n', cache=False)))       # 1 row — non-verb tag
print(len(k.inflect('먹다', cache=False)))                    # 36 rows
"
```

```bash
python3.10 -c "
import inflect_pattern as p
print(len(p.inflect('go','en',cache=False)))                 # 12
print(p.inflect('Haus','de',cache=False)[:2])                # hausen / hause — a noun, conjugated
print(p.inflect('go','ru',cache=False))                      # error row: ru is not a pattern language
"
```

```bash
python3.10 -c "
import inflect_pymorphy as p
print(len(p.inflect('книга','rus',cache=False)))             # 13
print(p.inflect('идти','rus',cache=False)[:2])               # INFN / VERB rows
"
python3.10 -c "
import inflect_pymorphy as p
p.inflect('идти','ru',cache=False)                           # NotImplementedError: 'ru' ≠ 'rus'
"
```

Korean accuracy was measured by exporting all conjugation functions from Classic's
`conjugator.js` under Node and diffing the 740 rows produced for 20 verbs against
`inflect_korean.inflect()`; 9 verbs had at least one difference
([Known limitations](#known-limitations) item 1).

The verb-class rules (EDICT tags, the `-eru` inference, the godan exceptions, the
行く て/た family) are pinned by `test_inflect_japanese.py`; the endpoint tests in
`test_app.py` cover the HTTP path including `verb_type`.

Japanese tables were compared as `(name, suffixes)` sets against
`zerotohero-nuxt/static/vendor/jp-conjugations/jp-conjugations.js`: 45 entries
each, identical suffixes, three renamed duplicates.

Row counts for pattern (12/30/13/48/50/15) and pymorphy (`идти` 71, `книга` 13)
were measured with the probes above, as was the per-request analyzer cost
(~40 ms warm).

The empty-lemma contract is covered by
`test_inflect_endpoints_return_no_forms_for_an_empty_lemma` in `test_app.py`
(all four routes → `200 []`, including a whitespace-only lemma).
