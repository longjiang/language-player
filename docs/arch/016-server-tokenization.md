# ARCH-016 — Server-Side Tokenization Pipeline

## Metadata

- **Arch ID**: ARCH-016
- **Feature**: Server-side tokenization and lemmatization pipeline (all L2 languages)
- **Type**: as-built
- **Status**: accepted
- **Created**: 2026-07-26
- **Last Updated**: 2026-12-11
- **ROADMAP Phase**: Cross-cutting (backend NLP)
- **Scope**: `zerotohero-python-server/` (Flask, active)
- **Source files**: `zerotohero-python-server/lemmatize_*.py`, `lemma_corrections.py`, `data/lemmatization-corrections/*.json`, `data/participle-alternatives/*.json`, `routes/text_routes.py`, `utils_nlp.py`, `utils_cache.py`, `romanize.py`, `app_directus.py`

---

## Overview

As of 2026-12-14, normalized word tokens exclude trailing superscript
footnote digits and their punctuation. The suffix is emitted in place with
an empty lemma list. Fresh analysis removes the attached reference before
calling the lemmatizer, so the word keeps its ordinary lemma and part of
speech (for example `raptaban¹²` is analyzed as `raptaban` → `raptar`);
cached raw analyses are split at normalization without being mutated. This
preserves source reconstruction for cached and fresh reads (SPEC-132).

The Python backend provides tokenization (lemmatization + pronunciation) for **all supported L2 languages** via a unified pipeline. Text enters through one of four API endpoints, is dispatched to the appropriate language-specific tokenizer, normalized into a consistent schema, and returned with optional romanization for non-Latin scripts.

This document covers the **server side only** — how the client consumes these endpoints is documented separately.

---

## Architecture Diagram

```mermaid
flowchart TD
    A[Client Request] --> B{Which Endpoint?}

    B -->|"/lemmatize-normalized"| C1[POST: single text]
    B -->|"/lemmatize-normalized/batch"| C2[POST: array of texts]
    B -->|"/lemmatize-video"| C3[GET: video_id + lang]
    B -->|"/lemmatize-video-normalized"| C4[GET: video_id + lang]

    C1 --> D[lemmatize_unified.lemmatize]
    C2 --> D
    C3 --> E[app_directus.get_and_lemmatize_video_by_id]
    C4 --> F[app_directus.get_and_lemmatize_video_by_id_normalized]

    E --> G[utils_video_lemma.lemmatize_video]
    G --> H[lemmatize_subs_lines_and_store_in_hash_table]
    H --> I{utils_nlp.lemmatizer_by_lang}
    I --> J[Language-specific lemmatizer]

    D --> K{LEMMATIZER_REGISTRY lookup}
    K -->|Found| L[Language-specific lemmatizer]
    K -->|Not found, try ISO 639-3| L
    K -->|Not found at all| M[_fallback_lemmatize: regex split]

    L --> N[_normalize: per-lemmatizer normalizer]
    M --> N
    N --> O[_recover_spaces: restore spaces from original text]
    O --> P[_romanize_if_needed: non-Latin → Latin]
    P --> Q[Unified Schema Response]

    F --> E
    F --> R[lemmatize_unified.normalize_by_lang]
    R --> O
```

---

## API Endpoints

All endpoints are registered in `routes/text_routes.py` and served by the Flask app (`app.py`) at `http://127.0.0.1:5001`.

### 1. `POST /lemmatize-normalized` (Primary)

**Purpose**: Lemmatize a single text string for on-the-fly tokenization (subtitle lines, text passages).

**Request**:
```json
{ "text": "你好世界", "l2": "zh" }
```

**Response** (unified schema):
```json
{
  "tokens": [
    { "text": "你好", "lemmas": [{"lemma": "你好", "part_of_speech": "l"}], "pronunciation": "nǐ hǎo" },
    { "text": " ", "lemmas": [] },
    { "text": "世界", "lemmas": [{"lemma": "世界", "part_of_speech": "n"}], "pronunciation": "shì jiè" }
  ]
}
```

### 2. `POST /lemmatize-normalized/batch` (Batch)

**Purpose**: Lemmatize multiple texts in one request (e.g., reader blocks).

**Request**:
```json
{ "texts": ["Heading text", "Paragraph one.", "Paragraph two."], "l2": "zh" }
```

**Response**:
```json
{
  "results": [
    [{ "text": "Heading", "lemmas": [...], "pronunciation": null }, ...],
    [{ "text": "Paragraph", "lemmas": [...], "pronunciation": null }, ...],
    ...
  ]
}
```

Each `results[i]` corresponds to `texts[i]` — matched by array index.

### 3. `GET /lemmatize-video` (Legacy)

**Purpose**: Lemmatize all subtitle lines of a video. Uses disk cache (local + remote PHP cache).

**Request**: `GET /lemmatize-video?video_id=75&lang=zh`

**Response** (legacy — raw per-lemmatizer output):
```json
{
  "e4d909c290d0fb1ca068ffaddf22cbd0": "[{\"word\":\"The\",\"lemma\":\"the\",\"pos\":\"DET\"}, ...]",
  "fe8ce58...": "[{\"word\":\"Hello\",\"lemma\":\"hello\",\"pos\":\"INTJ\"}, ...]"
}
```

⚠️ **LEGACY**. Values may be JSON-stringified. No unified schema. No space recovery. Prefer `/lemmatize-video-normalized`.

### 4. `GET /lemmatize-video-normalized` (Preferred)

**Purpose**: Same as legacy but normalizes every line's tokens into the unified schema with space recovery.

**Response** (unified):
```json
{
  "e4d909c...": {
    "tokens": [
      { "text": "The", "lemmas": [{"lemma": "the", "part_of_speech": "DET"}], "pronunciation": null },
      { "text": " ", "lemmas": [] },
      ...
    ]
  }
}
```

---

## The Unified Pipeline — `lemmatize_unified.py`

Every `POST /lemmatize-normalized` request flows through `lemmatize_unified.lemmatize(text, l2)`. This is the core dispatch engine.

### Pipeline Steps

```
1. LANGUAGE LOOKUP
   ├── Direct match in LEMMATIZER_REGISTRY (ISO 639-1 or ISO 639-3)
   ├── Fallback: ISO 639-1 → ISO 639-3 via utils_language.iso_639_3_by_code()
   └── Fallback: _fallback_lemmatize() — regex word/punctuation split

2. LEMMATIZER DISPATCH
   ├── Language-specific lemmatizer is called with raw text
   ├── Returns lemmatizer-specific raw format (e.g., jieba: [{word, pos, pronunciation}])
   └── Lemmatizer output is cached on disk (MD5 hash) to avoid re-computation

3. NORMALIZATION
   ├── _normalize() dispatches to the correct per-lemmatizer normalizer
   ├── SPEC-139: _normalize_spacy() applies audited lemma corrections first
   ├── SPEC-141: Spanish resolver ranks validated candidates with cue context
   ├── Converts raw format → unified schema:
   │   { "tokens": [{ "text": str, "lemmas": [{ "lemma": str, "part_of_speech": str }],
   │                  "pronunciation": str | null }] }
   └── _filter_empty() removes null/empty-text tokens

4. SPACE RECOVERY
   ├── _recover_spaces() walks the original text character by character
   ├── Finds each token in the original text
   ├── Inserts space/newline/tab gap tokens between word tokens
   └── Chinese/Japanese: no space tokens (text has no spaces)
       English/Korean: space tokens inserted at correct positions

5. ROMANIZATION (optional)
   ├── _romanize_if_needed() for non-Latin scripts
   ├── Korean: Hangul → Revised Romanization
   ├── Cyrillic: ru/bg/uk → Latin (ISO 9)
   ├── Greek: el → Latin (ISO 843)
   ├── Armenian: hy → Latin (ISO 9985)
   └── Georgian: ka → Latin (ISO 9984)

6. RESPONSE
   └── JSON with "tokens" key in unified schema
```

### Lemma corrections (SPEC-139, implemented 2026-12-11)

Before a spaCy token becomes a unified token, `_normalize_spacy()` calls
`lemma_corrections.apply_corrections(raw, l2)` ([`lemma_corrections.py`](../../zerotohero-python-server/lemma_corrections.py)).
The layer:

- validates the engine lemma against the language's LemmatizationList lemma
  column (loaded once per worker, ~6 MB for `es`);
- applies audited entries from
  `data/lemmatization-corrections/<l2>.json`:
  - `primary` **replaces** an invalid lemma (and can override
    `part_of_speech`, e.g. a verb form spaCy tagged `PROPN`);
  - `add` **appends** a second analysis without replacing the engine lemma
    (the adjective/participle + verb case).
- merges the **participle index**
  `data/participle-alternatives/<l2>.json` (29,183 Spanish surfaces): an `ADJ`
  token gets the table verb appended add-only, so `puesta` becomes
  `[puesto, poner]` while noun `puesto`, `casa`, and `como` are untouched.
  This is the SPEC-139 root fix; the per-surface F2 entries are transitional.
- is **fail-open** and **read-path**: the per-text and whole-video caches still
  store the engine's raw output, and the correction runs after retrieval, so
  existing cached content is fixed without a cache rebuild;
- is hooked into `_normalize_spacy()` only. Spanish has both the F1/F3 data and
  the participle index; `de`/`it`/`fr`/`pt`/`ca` still use transitional F2
  entries until their indexes land.

See [SPEC-139](../specs/139-lemma-validation-and-multi-analysis.md) for the
failure classes, data contract and language coverage.

### Spanish resolver (SPEC-141, implemented 2026-12-14)

After the SPEC-139 corrections, `_normalize_spacy()` applies the Spanish
resolver for `es`/`spa` only:

- `lemmatize()` and `normalize_by_lang()` forward the original cue text to
  `_normalize()` / `_normalize_spacy()` (`text=` keyword). Ranking runs before
  `_recover_spaces()` and `_filter_empty()`, so neighboring tokens are still
  available.
- `spanish_read.apply(raw, reviewed, text)` wraps one batched read-only lookup
  per line against the versioned SQLite candidate sidecar
  (`data/spanish-candidates-es.sqlite`, built and verified by
  `scripts/build_spanish_candidates.py`). There is no per-token file scan and
  no network call on the read path.
- `spanish_morphology.py` validates productive finite forms and
  attached-pronoun decompositions: the host must be attested in the TSV, the
  clitic chain legal, and `generate()` must reproduce the exact surface
  (accents and the reviewed `CONCEDELES` spelling included).
- `spanish_ranking.py` adds pronominal heads only when the versioned
  dictionary-head snapshot (`data/spanish-verb-heads.bin`) supports them, and
  applies two narrow contextual rules (the membership construction and the
  `saca`/`sacar` contrasts). Conflicts, unknown context or a missing/stale
  artifact keep model order or fall back to reviewed output.
- The ordered contract is unchanged: `lemmas[]` is deduplicated by lemma and
  POS, `lemma`/`pos`/`lemmas[0].part_of_speech` stay synchronized, and surface
  text, casing and offsets are untouched. Cached rows without cue text receive
  context-free corrections only. Raw caches are never rewritten.
- Mobile offline uses a lightweight TypeScript port of the morphology
  (`apps/mobile/lib/spanish-enclitics.ts`) against the existing v5 lemma table.

See [SPEC-141](../specs/141-spanish-subtitle-lemmatization.md).

### The LEMMATIZER_REGISTRY

Maps language codes (ISO 639-1 and ISO 639-3) to `(module, function_name, needs_lang_param)` tuples:

| Language | Codes | Tokenizer Module | Engine | needs_lang |
|---|---|---|---|---|
| Chinese | `zh`, `zho`, `zh-Hans`, `zh-Hant` | `lemmatize_han` | jieba (POS) + pypinyin | No |
| Japanese | `ja`, `jpn` | `lemmatize_japanese` | MeCab (Tagger) | No |
| Korean | `ko`, `kor` | `lemmatize_korean` | Kiwi (kiwipiepy, LGPL-3.0) | No |
| Russian | `ru`, `rus` | `lemmatize_russian` | pymorphy2 | No |
| Arabic | `ar`, `ara` | `lemmatize_camel` | CAMeL MLE + calima-msa-r13 (Qalsadi + Mishkal fallback) | No |
| Persian | `fa`, `fas` | `lemmatize_persian` | Hazm + PersianG2p | No |
| Turkish | `tr`, `tur` | `lemmatize_turkish` | Zeyrek | No |
| Burmese | `my`, `mya` | `lemmatize_burmese` | pyidaungsu | No |
| Vietnamese | `vi`, `vie` | `lemmatize_vietnamese` | Dictionary-first merge over wiktionary heads (surface-as-lemma) | No |
| Catalan | `ca` | `lemmatize_lemmatization_lists` | LemmatizationList (TSV lookup) | Yes |
| Danish | `da` | `lemmatize_simple` | Simplemma | Yes |
| German | `de` | `lemmatize_spacy` | spaCy `de_core_news_sm` (trimmed — parser/NER excluded) | Yes |
| Greek | `el` | `lemmatize_simple` | Simplemma | Yes |
| English | `en` | `lemmatize_lemmatization_lists` | LemmatizationList (TSV lookup) | Yes |
| Spanish | `es` | `lemmatize_spacy` | spaCy `es_core_news_sm` (trimmed — parser/NER excluded) | Yes |
| Finnish | `fi` | `lemmatize_simple` | Simplemma | Yes |
| French | `fr` | `lemmatize_lemmatization_lists` | LemmatizationList (TSV lookup) | Yes |
| Croatian | `hr` | `lemmatize_spacy` | spaCy (`hr_core_news_sm`) | Yes |
| Italian | `it` | `lemmatize_spacy` | spaCy `it_core_news_sm` (trimmed — parser/NER excluded) | Yes |
| Lithuanian | `lt` | `lemmatize_simple` | Simplemma | Yes |
| Macedonian | `mk` | `lemmatize_simple` | Simplemma | Yes |
| Norwegian Bokmål | `nb` | `lemmatize_simple` | Simplemma | Yes |
| Dutch | `nl` | `lemmatize_simple` | Simplemma | Yes |
| Polish | `pl` | `lemmatize_simple` | Simplemma | Yes |
| Portuguese | `pt` | `lemmatize_lemmatization_lists` | LemmatizationList (TSV lookup) | Yes |
| Romanian | `ro` | `lemmatize_lemmatization_lists` | LemmatizationList (TSV lookup) | Yes |
| Swedish | `sv` | `lemmatize_lemmatization_lists` | LemmatizationList (TSV lookup) | Yes |
| Ukrainian | `uk` | `lemmatize_lemmatization_lists` | LemmatizationList (TSV lookup) | Yes |
| Asturian | `ast` | `lemmatize_simple` | Simplemma | Yes |
| Bulgarian | `bg` | `lemmatize_simple` | Simplemma | Yes |
| Czech | `cs` | `lemmatize_simple` | Simplemma | Yes |
| Estonian | `et` | `lemmatize_simple` | Simplemma | Yes |
| Irish | `ga` | `lemmatize_simple` | Simplemma | Yes |
| Galician | `gl` | `lemmatize_simple` | Simplemma | Yes |
| Manx | `gv` | `lemmatize_simple` | Simplemma | Yes |
| Hungarian | `hu` | `lemmatize_simple` | Simplemma | Yes |
| Armenian | `hy` | `lemmatize_simple` | Simplemma | Yes |
| Indonesian | `id` | `lemmatize_simple` | Simplemma | Yes |
| Icelandic | `is` | `lemmatize_simple` | Simplemma | Yes |
| Georgian | `ka` | `lemmatize_simple` | Simplemma | Yes |
| Latin | `la` | `lemmatize_simple` | Simplemma | Yes |
| Latvian | `lv` | `lemmatize_simple` | Simplemma | Yes |
| Malay | `ms` | `lemmatize_simple` | Simplemma | Yes |
| Norwegian Nynorsk | `nn` | `lemmatize_simple` | Simplemma | Yes |
| Slovak | `sk` | `lemmatize_simple` | Simplemma | Yes |
| Slovenian | `sl` | `lemmatize_simple` | Simplemma | Yes |
| Albanian | `sq` | `lemmatize_simple` | Simplemma | Yes |
| Swahili | `sw` | `lemmatize_simple` | Simplemma | Yes |
| Tagalog | `tl` | `lemmatize_simple` | Simplemma | Yes |

> **Single source of truth (ADR-0029)**: `LEMMATIZER_REGISTRY` is
> authoritative for lemmatizer selection — including the offline lemma-table
> export, which derives its data source from the registry engine
> (`lemmatize_export.py`). Override only with a specific reason (e.g. engine
> unavailable in React Native: MeCab→kuromoji, Kiwi→kuromoji-ko, jieba→dict
> max-matching — see ARCH-018). The Chinese row above was updated 2026-08-08:
> the Han family routes via `lemmatize_han`.

### Additional Lemmatizers Not in Unified Pipeline

These exist in `utils_nlp.py`'s legacy `tokenizers` dictionary and are used by the legacy video lemmatization path:

| Tokenizer Module | Languages | Engine |
|---|---|---|
| `lemmatize_lemmatization_lists` | 24 languages (see below) | Pre-computed CSV lookup tables |

**Lemmatization list languages** (static lookup tables at `data/lemmatization-lists/lemmatization-{code}.txt`):
`ast`, `bul`, `cat`, `ces`, `cym`, `deu`, `eng`, `est`, `fas`, `fra`, `gla`, `gle`, `glg`, `glv`, `hun`, `ita`, `por`, `ron`, `rus`, `slk`, `slv`, `spa`, `swe`, `ukr`

---

## Language-Specific Tokenizer Details

### Han family — jieba + variant pronunciation (`lemmatize_han.py`)

**Engine**: [jieba](https://github.com/fxsjy/jieba) POS segmentation (big dictionary) + per-variant pronunciation

All Han-script languages (`zh`, `zho`, `zh-Hans`, `zh-Hant`, `cmn`, `yue`,
`nan`, `hak`, `wuu`, `hsn`, `cjy`, `cpx`, `gan`, `lzh`, `och`, `mnp`, `czo`,
`cdo`, `czh`, `cng`) route through `lemmatize_han.py` (2026-08-08). The
original `lemmatize_chinese.py` remains for the legacy video path.

**Raw output format**:
```python
[{"word": "世界", "pos": "n", "pronunciation": "shì jiè"}, ...]
```

**How it works**:
1. `jieba.posseg.cut(text)` — segments text into words with POS tags
   (`dict.txt.big` per ADR-0019, so traditional script segments as well as simplified).
2. Pronunciation policy (uninflected languages only, per ARCH-018 research):
   - `zh` / `zho` / `zh-Hans` / `zh-Hant` / `cmn` → tone-marked pinyin via pypinyin
   - `yue` → jyutping from the **cccanto lexicon** (`data/dictionaries.db`),
     loaded lazily into jieba's user dictionary (heads + simplified alternates)
     so Cantonese words segment correctly; pronunciation is the raw jyutping
     with tone digits (e.g. `nei5`, `se2`). When the full token has no cccanto
     entry, pronunciation is **polyfilled by greedy sub-segment lookup**:
     the token is split into dictionary-known pieces (e.g. `動物學` → `動物`
     + `學` → `dung6 mat6 hok6`). Cantonese has few homonyms, so piecewise
     readings are reliable; characters absent from the lexicon are skipped.
   - `lzh` (Literary Chinese / 文言文) → tone-marked pinyin via pypinyin.
     Literary Chinese is read aloud with the modern Mandarin sound values of
     its characters (酒德颂 → `jiǔ dé sòng`), so pypinyin is the correct
     reading source. `lzh` joined the pinyin policy on 2026-08-12; its jieba
     cache namespace was bumped to `jieba-han-v2` so rows cached before the
     policy (empty readings) are never reused.
   - other Han variants → no pronunciation yet
3. Cache key: `cache/lemmatization/jieba/{lang}/{md5}` (lzh → `jieba-han-v2/{lang}/{md5}`)

**POS tags**: jieba's POS tagset (e.g., `n` = noun, `v` = verb, `a` = adjective,
`l` = idiom, `x` = punctuation).

**Han is lemma-less**: the surface form IS the lemma for every Han variant.
There is no inflection to reduce.

### SEA family (`lemmatize_sea.py` + `thai_g2p.py`)

Thai (`th`) is the one SEA language with a real server segmenter and a
rule-based pronunciation engine:

- **Segmentation**: PyThaiNLP `newmm` word tokenizer (dictionary + HMM).
  ASCII runs (ISBNs, URLs, Latin names) are kept as single tokens.
- **Pronunciation**: `thaiphon` **Paiboon+** — hyphen-separated syllables,
  doubled long vowels, and tone diacritics (`สวัสดี → sà-wàt-dii`,
  `ภาษาไทย → paa-sǎa-tai`). This is the "RTGS-style romanization with tone
  marks" shown as ruby. Single alphabet letters use their letter-name
  readings (`ก → gɔɔ`, `ส → sɔ̌ɔ`), which the generic rules cannot infer.
- Tokens are surface-as-lemma (Thai is uninflected).

Khmer (`km`), Lao (`lo`), and Tibetan (`bo`) remain scriptio-continua with
no dedicated server segmenter: ICU word break (Unicode UAX #29) via PyICU
when installed, otherwise the generic punctuation-delimited regex. They have
no pronunciation. Burmese (`my`) is not here — it keeps
`lemmatize_burmese.py` (pyidaungsu).

---

### Japanese — MeCab (`lemmatize_japanese.py`)

**Engine**: [MeCab](https://taku910.github.io/mecab/) morphological analyzer

**Raw output format**:
```python
[{"word": "食べる", "lemma": "食べる", "pos": "動詞", "pronunciation": "タベル"}, ...]
```

**How it works**:
1. `MeCab.Tagger().parse(text)` — full morphological parse
2. Tab-separated output: `surface\tsurface_pronunciation\tlemma_pronunciation\tlemma\tpos\t...`
3. **Lemma cleanup**: If lemma contains `-代名詞` suffix (e.g. `私-代名詞`), strips after `-`
4. **Katakana-as-lemma fix**: If lemma is all-katakana but surface contains kanji (e.g., proper noun `葉子 → ヨウコ`), uses surface as lemma
5. Pronunciation is katakana (surface reading)
6. Cache key: `cache/lemmatization/mecab/jpn/{md5}`

**POS tags**: MeCab's native POS system (e.g., `動詞` = verb, `名詞` = noun, `助詞` = particle, `補助記号-*` = punctuation).

---

### Korean — Kiwi (`lemmatize_korean.py`)

**Engine**: [Kiwi](https://github.com/bab2min/kiwipiepy) (`kiwipiepy`,
LGPL-3.0, C++ core with Python bindings)

Replaces konlpy Okt (Java 17) — adopted 2026-08-09 after the SPEC-057 §4.9
prototype. Verified on the SPEC-056 Korean corpus:

- fixes particle lemmas in context (`는→는`, `서→서` — Okt returned
  `늘다`/`서다`)
- splits Okt's 34-char glued token into proper morphemes
- weighted dictionary coverage: surface 48% → 61%, lemma 65% → 68%
- warm latency ~1.6 ms per 200-char block vs Okt ~84 ms (cache-free); the
  ~0.9 s one-time model load is lazy, once per process
- the suppletive override (`드시→들다`) is ported from the mobile
  kuromoji-ko path so online/offline output stays in sync

**Raw output format** (same shape as the old Okt path, so
`_normalize_okt` is unchanged):
```python
[{"stem": "먹다", "text": "먹", "pos": "VV", "offset": 0, "length": 1, "unknown": False}, ...]
```

**How it works**:
1. `Kiwi.tokenize(text)` — morphological analysis (surface morphemes,
   lemmas, POS, byte offsets)
2. `text` is the exact surface substring `original[start:end]` — Kiwi's
   `form` is the canonical morpheme (e.g., `부르` for surface `불` in
   `불렀`), so the surface slice keeps `_recover_spaces` and format ranges
   byte-aligned
3. `stem` is Kiwi's lemma (e.g., `부르다`) with the suppletive override
   applied (`드시→들다`)
4. Offsets (`start`/`end` from Kiwi) tile the original text exactly
5. Cache key: `cache/lemmatization/kiwi-v2/kor/{md5}` (namespace bumped so
   stale Okt caches are never served)

**POS tags**: Kiwi's Sejong-style tagset (e.g., `NNG` = common noun, `NNP` =
proper noun, `VV` = verb, `JX`/`JKO` = particles, `SF` = sentence-final
punctuation).

---

### Russian — pymorphy2 (`lemmatize_russian.py`)

**Engine**: [pymorphy2](https://github.com/pymorphy2/pymorphy2) morphological analyzer

**Raw output format**:
```python
[{"word": "хорошая", "lemmas": [
    {"lemma": "хороший", "pos": "ADJF", "morphologies": "sing, femn, nomn"}
]}, ...]
```

**How it works**:
1. `re.findall(r'\w+|[^\w\s]', text)` — word/punctuation tokenization
2. For each token: `pymorphy2.MorphAnalyzer().parse(token)` — morphological analysis
3. Multiple parses are possible — grouped by `(lemma, pos)` to deduplicate
4. Each parse includes inflection morphology (case, gender, number, etc.)
5. Punctuation tokens get `pos: "PUNCT"` directly
6. Cache key: `cache/lemmatization/pymorphy2/rus/{md5}`

**POS tags**: pymorphy2's OpenCorpora tagset (e.g., `ADJF` = adjective full, `NOUN`, `VERB`, `INFN`, `PRTF` = participle full).

---

### Arabic — Qalsadi + Mishkal (`lemmatize_arabic.py`)

**Engine**: [Qalsadi](https://github.com/linuxscout/qalsadi) lemmatizer + [Mishkal](https://github.com/linuxscout/mishkal) vocalizer + [pyarabic](https://github.com/linuxscout/pyarabic)

**Raw output format** (nested array — each token is an array of alternative lemma analyses):
```python
[[{"word": "السلام", "pronunciation": "a l s s a l a m u", "lemma": "سلام", "pos": "noun"}], ...]
```

**How it works**:
1. `araby.tokenize(text)` — tokenize the original (unvocalized) text
2. `vocalizer.tashkeel(text)` — add diacritical marks (tashkeel) for pronunciation
3. `araby.tokenize(vocalized_text)` — tokenize the vocalized version
4. `lemmer.lemmatize_text(text, return_pos=True)` — lemma + POS extraction
5. `trans.convert(token, 'arabic', 'sampa')` — Buckwalter/SAMPA transliteration for pronunciation
6. Each token maps to an array of alternative lemma analyses
7. Lemmatizer can be called with or without pronunciation (`pronunciation=False` for speed)
8. Cache key: `cache/lemmatization/qalsadi/ara/{md5}`

**POS tags**: Qalsadi's tagset (e.g., `noun`, `verb`, `punc`).

---

### Persian — Hazm + PersianG2p (`lemmatize_persian.py`)

**Engine**: [Hazm](https://github.com/roshan-research/hazm) lemmatizer + [PersianG2p](https://github.com/persiannlp/PersianG2p) grapheme-to-phoneme

**Raw output format**:
```python
[{"word": "دارد", "lemmas": [{"lemma": "داشتن"}, {"lemma": "دار"}], "stem": "دار", "pronunciation": "dârad"}, ...]
```

**How it works**:
1. `re.findall(r'\b\w+\b|[^\w\s]', text)` — word/punctuation tokenization
2. `lemmatizer.lemmatize(token)` — returns `lemma#stem` for verbs, `lemma` for non-verbs
3. **Verb lemma convention**: Persian infinitives end in `ن` — if the verb stem `دار` is different from the lemma, adds `دار + ن → داشتن`
4. `Persian_g2p_converter.transliterate(text, secret=True)` — Latin transliteration for pronunciation
5. Pronunciation words are aligned 1:1 with tokenized words
6. Cache key: `cache/lemmatization/hazm/fas/{md5}`

---

### Turkish — Zeyrek (`lemmatize_turkish.py`)

**Engine**: [Zeyrek](https://github.com/erayerdin/zeyrek) morphological analyzer

**Raw output format** (nested array — each token is an array of alternative analyses):
```python
[[{"word": "gördüm", "lemma": "görmek", "pos": "Verb", "morphemes": "gör+dü+m"}, ...], ...]
```

**How it works**:
1. `analyzer.analyze(text)` — full morphological analysis
2. Each token has multiple possible parses (Turkish is highly agglutinative)
3. Each parse includes the surface word, lemma, POS, and morpheme breakdown
4. Cache key: `cache/lemmatization/zeyrek/tur/{md5}`

**POS tags**: Zeyrek's tagset (e.g., `Verb`, `Noun`, `Adj`, `Punc`).

---

### Burmese — pyidaungsu (`lemmatize_burmese.py`)

**Engine**: [pyidaungsu](https://github.com/ye-kyaw-thu/pyidaungsu) syllable/word tokenizer

**Raw output format**:
```python
[{"word": "ကျွန်တော်"}, {"word": "တို့"}, {"word": "အကြောင်းကြောင်း"}, ...]
```

**How it works**:
1. Text is split by `\n` and tokenized line by line (pyidaungsu can't handle newlines)
2. `pds.detect(line)` — auto-detect language (Burmese, Shan, etc.)
3. `pds.tokenize(line, lang=lang, form="word")` — word-level tokenization
4. Re-joins lines with `\n` gap tokens
5. **Burmese is lemma-less**: `lemma_from_word()` returns word unchanged
6. Cache key: `cache/lemmatization/pyidaungsu/mya/{md5}`

---

### spaCy — `lemmatize_spacy.py` (Last Resort per ADR-0018)

**Engine**: [spaCy](https://spacy.io/) with language-specific models

Per [ADR-0018](../adr/0018-tokenizer-prefer-simplemma-over-spacy.md), spaCy is treated as a **last resort** tokenizer. It is the most accurate but also the slowest. In the unified pipeline, only **Croatian (`hrv`)** actively uses spaCy — all other languages previously routed to spaCy now use Simplemma or LemmatizationList.

**Exception (SPEC-057 §4.6, implemented 2026-08-09)**: `de`/`es`/`it` use
spaCy again, but in **trimmed** form — the models are loaded with
`exclude=("parser", "ner")`. The spaCy lemmatizer is a rule-based component
that consumes `token.tag_`/`pos_` from the tagger/morphologizer, so the
parser and NER are irrelevant to lemma extraction. The static
LemmatizationList tables cannot disambiguate POS (`como→comer`,
`corsi→correre`) and miss inflected forms (`Gesetzestexte`, `staatliche`);
trimmed spaCy fixes both. Verified on the SPEC-056 corpus: identical lemmas
to the full pipeline at **de 20.8 / it 16.0 / es 14.0 ms** per 200-token
block (full pipeline: 41.8 / 35.7 / 31.2 ms) — roughly half the full-pipeline
latency and comfortably inside the < 50 ms budget. Cache namespace is
`spacy-trim-v2` for these three so stale full-pipeline cache entries are
never served.

**Model mapping** (for reference — `hr_core_news_sm` runs full; `de_core_news_sm`/`it_core_news_sm`/`es_core_news_sm` run trimmed):

| ISO 639-3 | spaCy Model | Language | Unified Pipeline |
|---|---|---|---|
| `cat` | `ca_core_news_sm` | Catalan | LemmatizationList |
| `dan` | `da_core_news_sm` | Danish | Simplemma |
| `deu` | `de_core_news_sm` | German | ⚠️ **spaCy (trimmed — parser/NER excluded)** |
| `ell` | `el_core_news_sm` | Greek | Simplemma |
| `eng` | `en_core_web_sm` | English | LemmatizationList |
| `spa` | `es_core_news_sm` | Spanish | ⚠️ **spaCy (trimmed — parser/NER excluded)** |
| `fin` | `fi_core_news_sm` | Finnish | Simplemma |
| `fra` | `fr_core_news_sm` | French | LemmatizationList |
| `hrv` | `hr_core_news_sm` | Croatian | ⚠️ **spaCy (only active user)** |
| `ita` | `it_core_news_sm` | Italian | ⚠️ **spaCy (trimmed — parser/NER excluded)** |
| `lit` | `lt_core_news_sm` | Lithuanian | Simplemma |
| `mkd` | `mk_core_news_sm` | Macedonian | Simplemma |
| `nob` | `nb_core_news_sm` | Norwegian Bokmål | Simplemma |
| `nld` | `nl_core_news_sm` | Dutch | Simplemma |
| `pol` | `pl_core_news_sm` | Polish | Simplemma |
| `por` | `pt_core_news_sm` | Portuguese | LemmatizationList |
| `ron` | `ro_core_news_sm` | Romanian | LemmatizationList |
| `swe` | `sv_core_news_sm` | Swedish | LemmatizationList |
| `ukr` | `uk_core_news_sm` | Ukrainian | LemmatizationList |

**Special mappings**:
- Norwegian Nynorsk (`nno`) and generic Norwegian (`nor`) → use `nob` (Bokmål model)
- `jpn`, `kor`, `rus`, `zho` also have spaCy models but are **not used** — dedicated tokenizers (MeCab, Kiwi, pymorphy2, jieba) are preferred
- `xx_ent_wiki_sm` (multi-language NER) is available for fallback

**Raw output format**:
```python
[{"word": "The", "lemma": "the", "pos": "DET"}, ...]
```

SPEC-139 may add a `lemmas` list (and override `lemma`/`pos`) before
normalization; SPEC-141 then ranks and renders the Spanish `lemmas` list;
`_normalize_spacy()` consumes `t["lemmas"]` when present.

**How it works**:
1. Lazy-load spaCy models (kept in memory after first use)
2. `spacy.prefer_gpu()` for GPU acceleration
3. `nlp(text)` — full NLP pipeline for other languages; for de/es/it the model is loaded with `exclude=("parser", "ner")`, leaving `tok2vec → tagger → morphologizer → lemmatizer → attribute_ruler`
4. Extracts `token.text`, `token.lemma_`, `token.pos_` for each token
5. Cache key: `cache/lemmatization/spacy-trim-v2/{lang}/{md5}` for de/es/it, `cache/lemmatization/spacy/{lang}/{md5}` otherwise

**POS tags**: spaCy's Universal Dependencies tagset (e.g., `DET`, `NOUN`, `VERB`, `ADJ`, `PROPN`, `PUNCT`).

> **⚠️ Still needed for**: Croatian (`hrv`, full pipeline — no Simplemma or
> LemmatizationList coverage) and de/es/it (`deu`/`spa`/`ita`, trimmed —
> POS-aware lemmatization per SPEC-057 §4.6). Also used by the **legacy
> video cache** — cached subtitle data for 19 languages was tokenized with
> spaCy before ADR-0018 was applied. See [Legacy vs. Unified Pipeline](#legacy-vs-unified-pipeline).

---

### Simplemma Languages (27 languages) — `lemmatize_simple.py`

**Engine**: [Simplemma](https://github.com/adbar/simplemma) — dictionary-based lemmatizer

**ISO 639-3 → ISO 639-1 mapping**:

| ISO 639-3 | ISO 639-1 | Language |
|---|---|---|
| `ast` | `ast` | Asturian |
| `bul` | `bg` | Bulgarian |
| `cat` | `ca` | Catalan |
| `ces` | `cs` | Czech |
| `cym` | `cy` | Welsh |
| `dan` | `da` | Danish |
| `deu` | `de` | German |
| `ell` | `el` | Greek |
| `eng` | `en` | English |
| `enm` | `enm` | Middle English |
| `est` | `et` | Estonian |
| `fas` | `fa` | Persian |
| `fin` | `fi` | Finnish |
| `fra` | `fr` | French |
| `gla` | `gd` | Scottish Gaelic |
| `gle` | `ga` | Irish |
| `glg` | `gl` | Galician |
| `glv` | `gv` | Manx |
| `hbs` | `hbs` | Serbo-Croatian |
| `hin` | `hi` | Hindi |
| `hun` | `hu` | Hungarian |
| `hye` | `hy` | Armenian |
| `ind` | `id` | Indonesian |
| `isl` | `is` | Icelandic |
| `ita` | `it` | Italian |
| `kat` | `ka` | Georgian |
| `lat` | `la` | Latin |
| `lav` | `lv` | Latvian |
| `lit` | `lt` | Lithuanian |
| `ltz` | `lb` | Luxembourgish |
| `mkd` | `mk` | Macedonian |
| `msa` | `ms` | Malay |
| `nld` | `nl` | Dutch |
| `nno` | `nn` | Norwegian Nynorsk |
| `nob` | `nb` | Norwegian Bokmål |
| `pol` | `pl` | Polish |
| `por` | `pt` | Portuguese |
| `ron` | `ro` | Romanian |
| `rus` | `ru` | Russian |
| `slk` | `sk` | Slovak |
| `slv` | `sl` | Slovenian |
| `sme` | `se` | Northern Sami |
| `spa` | `es` | Spanish |
| `sqi` | `sq` | Albanian |
| `swa` | `sw` | Swahili |
| `swe` | `sv` | Swedish |
| `tgl` | `tl` | Tagalog |
| `tur` | `tr` | Turkish |
| `ukr` | `uk` | Ukrainian |

> **Registry note**: despite the `hin` mapping above, Hindi is **not**
> registered to Simplemma — [ADR-0018](../adr/0018-tokenizer-prefer-simplemma-over-spacy.md)
> excludes it ("breaks too many words"). As of SPEC-057 (2026-08-09),
> `hi`/`hin` route to spaCy's multilingual `xx_ent_wiki_sm` (the ADR's named
> fallback); that model has no lemmatizer, so lemmas stay surface-as-lemma.

**Raw output format**:
```python
[{"lemma": "the", "word": "The"}, {"lemma": "cat", "word": "cat"}, ...]
```

**How it works**:
1. `simplemma.simple_tokenizer(text)` — word tokenization
2. `simplemma.text_lemmatizer(text, lang=iso639_1)` — dictionary-based lemmatization
3. Tokens and lemmas are zipped 1:1 (must have same length)
4. Cache key: `cache/lemmatization/simplemma/{lang}/{md5}`

> **Note**: Simplemma supports 45+ languages internally, but only 27 are registered in `LEMMATIZER_REGISTRY`. The rest serve as a fallback layer. Per [ADR-0018](../adr/0018-tokenizer-prefer-simplemma-over-spacy.md), Simplemma is now preferred over spaCy for all languages except Croatian (`hrv`) — the registry entries reflect this ordering.

---

### Lemmatization Lists (`lemmatize_lemmatization_lists.py`)

Per [ADR-0018](../adr/0018-tokenizer-prefer-simplemma-over-spacy.md), LemmatizationList is the **highest-priority** general-purpose tokenizer. It is now integrated into the unified pipeline via `LEMMATIZER_REGISTRY` for languages where lookup tables exist.

Uses pre-computed TSV lookup tables.

**Source**: `data/lemmatization-lists/lemmatization-{iso639-1}.txt`
**Format**: `lemma\tsurface_form` (tab-separated, one pair per line)

**How it works**:
1. Loads the TSV file into a `{surface: [lemma1, lemma2, ...]}` dictionary
2. Regex tokenizes text into words and punctuation
3. Looks up each word in the dictionary
4. Marks each token with `pos: "punct"` or `pos: "word"`
5. Lemmas are attached as `[{lemma: str}]` arrays

**Supported languages**: 24 (see list above).

---

### Vietnamese — dictionary-first merge (`lemmatize_vietnamese.py`)

**Engine**: [pyvi](https://github.com/trungtv/pyvi) `ViTokenizer` (MIT).
Adopted 2026-08-09 after benchmarking pyvi 0.1.1, underthesea 9.5, and a
dictionary-first merge on the SPEC-056 vi corpus (SPEC-057 §4.10). pyvi was
chosen for its MIT license, speed, and correct merging of reduplicatives
(`líu lo`, `ríu rít`, `lấp lánh`) that the application dictionary lacks.
Merged tokens that are not dictionary headwords resolve through the existing
LLM fallback — the gap is dictionary data, not segmentation. Surface = lemma
(Vietnamese is analytic); casing is preserved (`Hà Nội` stays `Hà Nội`).

Benchmark (weighted dict coverage, case-insensitive lookup):

| Candidate | Dict coverage | Multiword tokens | Warm ms/block |
|---|---:|---:|---:|
| regex baseline | 96.5% | 0 | 0.03 |
| pyvi 0.1.1 | 94.2% | 36 | 0.9 |
| underthesea 9.5 | 91.8% | 43 | 4.8 |
| **pyvi 0.1.1 (adopted)** | **94.2%** | 36 | **0.9** |
| dict-first merge | 97.3% | 38 | 0.34 |

**Raw output format**: `[{"word": "Quốc ngữ", "lemma": "Quốc ngữ"}, ...]`

**How it works**:
1. `ViTokenizer.tokenize(text)` — word segmentation with underscores
   (`Chim hót líu_lo trên cành .`)
2. Split by spaces, replace `_` with space for display
3. Lemma = surface (no inflection; casing preserved)
4. Cache key: `cache/lemmatization/vi-pyvi-v1/vie/{md5}` (the legacy
   wrapper's `qalsadi`/`ara` cache bug is gone)

**Dictionary lookup**: `WiktionaryLoader.batch_lookup` now falls back to a
case-insensitive match (Python-lowered index, capped at 350k keys) so
capitalized sentence-initial forms and `Đ/đ`-style Unicode case pairs hit.
This is language-agnostic and also fixes other wiktionary-backed languages.

---

## Unified Response Schema

All normalized endpoints return this schema:

```typescript
interface UnifiedTokens {
  tokens: UnifiedToken[];
}

interface UnifiedToken {
  text: string;                                    // Surface form as it appears in text
  lemmas: Lemma[];                                 // Array of lemma analyses (empty for spaces/punctuation)
  pronunciation?: string | null;                   // Phonetic representation (pinyin, katakana, IPA, etc.)
}

interface Lemma {
  lemma: string;                                   // Base/dictionary form
  part_of_speech: string;                          // POS tag (lemmatizer-specific tagset)
}
```

**Key design decisions**:
- **`lemmas` is always an array** — some tokenizers return multiple alternative analyses (Arabic, Turkish, Russian, Persian). The first lemma in the array is the primary analysis.
- **Space tokens** have `text: " "`, `lemmas: []` — they represent gaps between words in the original text
- **Punctuation tokens** have `text: "。"`, `lemmas: []` — punctuation is preserved but not lemmatized
- **`pronunciation` is null for Latin-script languages** — only CJK, Arabic, Persian, Cyrillic, and other non-Latin scripts get pronunciation data
- **POS tags are NOT normalized** across tokenizers — each tokenizer uses its own tagset. Clients should treat POS tags as opaque strings for display purposes.

> **Non-word rule (2026-08-08)**: whitespace and punctuation/symbol-only tokens
> are `lemmas: []` in **every** engine. This is enforced centrally in
> `_filter_empty()` via `_is_nonword()` (Unicode `P`/`S` categories + whitespace),
> so jieba/MeCab punctuation (`，`/`。`), `_recover_spaces()` gaps, and the
> regex fallback all agree. Genuine words — CJK ideographs, digits, particles
> (助詞), and apostrophe-words like `don't` — always keep their lemmas.

---

## Caching Architecture

### Per-Text Lemmatization Cache (disk)

Used by: `POST /lemmatize-normalized`, `POST /lemmatize-normalized/batch`

```
cache/lemmatization/{lemmatizer_name}/{lang_code}/{md5_hash}
```

- **Key**: MD5 hash of the input text
- **Value**: JSON-serialized raw lemmatizer output (not normalized)
- **Scope**: Local disk only
- **Invalidation**: Manual deletion only
- **SPEC-139**: corrections run **after** this cache is read; raw cached output
  is not rewritten, so a correction takes effect without deleting entries.

Each lemmatizer module calls `load_from_lemmatization_cache()` before processing and `save_to_lemmatization_cache()` after. The cache is checked at the lemmatizer level, before normalization.

### Video Lemmatization Cache (remote + local)

Used by: `GET /lemmatize-video`, `GET /lemmatize-video-normalized`

```
cache/lemmatized_subs/{lang_code}/{video_id}          # Local fallback
http://server.chinesezerotohero.com/load-lemmatized-subs-cache.php  # Remote primary
```

- **Key**: `(video_id, lang_code)` — MD5 hashes of individual subtitle lines
- **Value**: JSON `{ md5_hash: lemmatized_line, ... }`
- **Scope**: Remote PHP cache (primary), local disk (fallback)
- **Builder**: `lemmatize_all_videos(lang_code)` processes all videos for a language and populates the cache

### Inflection Cache (disk)

Used by: inflection endpoints (`/inflect-*`)

```
cache/inflection/{inflector_name}/{lang_code}/{md5_hash}
```

Same pattern as lemmatization cache but for inflection tables.

---

## Romanization

Non-Latin scripts get Latin transliteration via `romanize.py`. The romanization is applied during normalization, after the lemmatizer runs.

### Supported Scripts

| Language(s) | Script | Standard | Romanizer Function |
|---|---|---|---|
| Korean (`ko`, `kor`) | Hangul | Revised Romanization (koroman) | `koroman.romanize()` (PyPI) |
| Russian (`ru`, `rus`) | Cyrillic | ISO 9 (adjusted) | `_ru_map` char lookup |
| Bulgarian (`bg`) | Cyrillic | ISO 9 (+ Bulgarian-specific) | `_bg_map` char lookup |
| Ukrainian (`uk`) | Cyrillic | ISO 9 (+ Ukrainian-specific) | `_uk_map` char lookup |
| Greek (`el`, `ell`) | Greek | ISO 843 | `_EL_MAP` char lookup |
| Armenian (`hy`, `hye`) | Armenian | ISO 9985 | `_HY_MAP` char lookup |
| Georgian (`ka`) | Georgian (Mkhedruli) | ISO 9984 | `_KA_MAP` char lookup |
| Thai (`th`, `tha`) | Thai | Paiboon+ (tone-marked learner romanization) | `thai_g2p.thai_romanize_tone_marked()` via `thaiphon` |
| Hindi (`hi`, `hin`) | Devanagari | ISO 15919-style (transliteration; inherent vowel written) | `romanize_hi()` state machine |

### Korean Romanization Details

Korean romanization uses the **`koroman` PyPI package** (MIT, pure Python) — the same codebase as the `koroman` npm package used by the mobile offline tokenizer, so online and offline output is byte-identical. koroman applies the National Institute of Korean Language rules:

- Liaison (연음화) — e.g. `꽃이 → kkochi`, `없어요 → eopseoyo`
- Nasal assimilation (비음화) — e.g. `국물 → gungmul`
- Lateralization (유음화) — e.g. `곧이 → goji`, `같이 → gachi`
- Aspiration / consonant-cluster simplification — e.g. `좋아합니다 → joahamnida`, `밟다 → bapda`, `닭고기 → dakgogi`

Defaults: lowercase, pronunciation rules on, no hyphens.

Known tradeoff: koroman does no morphological analysis, so proper-noun exceptions romanize by pronunciation rather than orthography (`묵호 → muko`, `집현전 → jipyeonjeon`).

> **History**: this replaced a hand-written Hangul decomposer (`_romanize_korean`) whose output was not standard RR (e.g. `jotahapnida`, `eopsda`, `dalkgogi`). Commit `39bd078` (server).

### Hindi Romanization Details

Devanagari consonants carry an **inherent vowel** (`क` is `ka`, not `k`), so Hindi cannot use a flat character map like the Cyrillic/Greek/Armenian/Georgian romanizers. `romanize_hi()` is a small state machine: it emits a consonant's base, then a following virama (`्`) suppresses the inherent `a`, a following vowel sign (matra) replaces it, and anything else keeps `a`. Consonant+nukta pairs (`क़ → q`, `ड़ → ṛ`, …) are consumed as one unit before that lookahead; ZWJ/ZWNJ and variation selectors are stripped first so they cannot break it; anusvara `ं → ṁ`, chandrabindu `ँ → m̐`, visarga `ः → ḥ`, avagraha `ऽ → ʼ`. It is ISO 15919-style — a transliteration, so the inherent vowel is written (`राम → rāma`), not a schwa-deleted pronunciation transcription.

Registered for both `hi` and `hin`; Hindi reaches it through `lemmatize_spacy` → `_normalize_spacy` → `_romanize_if_needed`, so no lemmatizer change was needed and no cache namespace was bumped (the video cache stores raw lemmatizer output and normalization runs per request — ARCH-034). Keep `test_romanize.py`'s Hindi corpus byte-identical to `apps/mobile/lib/romanize.test.ts` (ARCH-018).

**Not romanized by `romanize.py`**: Chinese (uses pinyin directly from
jieba), Japanese (uses katakana from MeCab), Arabic (uses Buckwalter/SAMPA
from Qalsadi), Persian (uses Latin from PersianG2p), Burmese. Thai is also
not in `romanize.py`; it uses `thaiphon` Paiboon+ directly in
`thai_g2p.py` (same output is embedded in the offline dictionary download).

---

## Language Classes & Segmentation Ladder

Tokenization strategy is driven by **writing system**, not by an ad-hoc
per-code registry. The unified registry now derives from these classes:

| Class | Scripts | Segmentation | Lemma mode | Examples |
|---|---|---|---|---|
| `space` | Latin, Cyrillic, Arabic, … | regex word-split | per-language | en, ru, ar, hi |
| `han` | CJK ideographs | jieba (big dict) + optional variant lexicon | surface-as-lemma | zh, yue, cmn, nan, hak, wuu, lzh, … |
| `cjk-morph` | CJK + kana/hangul | morphological analyzer | dictionary form | ja (MeCab), ko (Kiwi) |
| `sea` | Thai/Khmer/Lao/Tibetan | Thai: PyThaiNLP `newmm`; km/lo/bo: ICU word break (or regex fallback) | surface-as-lemma | th, km, lo, bo |

**Segmentation fallback ladder** (applies to every language):

1. Morphological analyzer where one exists (ja, ko, zh via jieba).
2. Generic Han segmenter (jieba `dict.txt.big`) for all `han` codes, with a
   per-variant lexicon overlay when available (yue → cccanto).
3. Dictionary max-match for scriptio-continua languages with a lexicon.
4. ICU word break (UAX #29) for `sea` languages without a lexicon (km/lo/bo).
5. Regex split — only correct for `space` languages.

**Current vs target (2026-08-08):**

| Family | Online status | Pronunciation | Notes |
|---|---|---|---|
| zh / cmn | ✅ jieba + pypinyin | ✅ pinyin | unchanged |
| yue | ✅ jieba + cccanto overlay | ✅ jyutping (lexicon) | new |
| nan / hak / wuu / hsn / cjy / cpx / gan / lzh / och / … | ✅ jieba segmentation | ⬜ none yet | new |
| th / km / lo / bo | ✅ ICU word break when `pyicu` installed, else regex | ⬜ none | new; lexicons are the next data goal |
| my | ✅ pyidaungsu | ⬜ none | unchanged |

**Lexicon contract**: variant/SEA lexicons follow the cedict/cccanto shape —
`head`, `alternate`, `pronunciation` — so the same data serves both server
segmentation and mobile offline dictionary max-match (Phase D follow-up:
download these lexicons on mobile and finish the generic dict worker path).

---

## Legacy vs. Unified Pipeline

The codebase has two parallel tokenization paths:

| Aspect | Legacy (`/lemmatize-video`) | Unified (`/lemmatize-normalized`) |
|---|---|---|
| **Dispatcher** | `utils_nlp.lemmatizer_by_lang()` → `importlib` | `lemmatize_unified.LEMMATIZER_REGISTRY` |
| **Output format** | Raw per-lemmatizer (mixed types) | Unified `{tokens: [...]}` schema |
| **Space recovery** | No | Yes (`_recover_spaces`) |
| **Pronunciation normalization** | Raw (inconsistent) | Normalized to `pronunciation` field |
| **Caching** | Remote PHP + local disk | Local disk only |
| **Used by** | Video pre-caching | On-the-fly text tokenization |
| **Language coverage** | 70 languages (spaCy + Simplemma + all dedicated) | 70+ languages (registry + fallback) |

### Cached spaCy Results from Legacy Endpoint

> ⚠️ **Important**: The legacy `/lemmatize-video` endpoint dispatches through `utils_nlp.lemmatizer_by_lang()`, NOT through `lemmatize_unified.LEMMATIZER_REGISTRY`. The legacy dispatcher was built before the unified pipeline existed and routes languages directly to spaCy where a spaCy model is available.

This means that **cached video subtitles** for languages like Danish, German, English, Finnish, French, Italian, etc. were originally tokenized with **spaCy**, even though the unified pipeline now uses Simplemma or LemmatizationList for these same languages (per ADR-0018).

When a client requests `/lemmatize-video-normalized`, it normalizes cached data that was produced by the legacy pipeline. The `normalize_by_lang()` function converts the raw cached output to the unified schema, but it normalizes from whatever tokenizer originally produced the data — which for 19 languages was spaCy.

**Cached data is NOT re-tokenized**: The cache stores raw lemmatizer output. Since the cache key is the MD5 of the input text, re-tokenizing would produce a different cache entry under the same key if the tokenizer changed. The cache stores `{md5: raw_output}` so the data is bound to the original tokenizer. To update cached data to use the new tokenizers, the remote PHP cache must be invalidated and rebuilt.

**Migration path**:
- **New `/lemmatize-normalized` requests** use the ADR-0018-preferred tokenizer immediately (Simplemma/LemmatizationList where available) — no migration needed.
- **Cached `/lemmatize-video` data** remains spaCy-tokenized until the cache is invalidated and rebuilt.
- **`/lemmatize-video-normalized`** normalizes from whatever the cache contains — if rebuilt, it uses the new preferred tokenizer automatically.

### `serverCacheTokenizers` in the Client

The Classic Nuxt `tokenizer-factory.js` maintains a `serverCacheTokenizers` registry that tracks which tokenizer originally produced the cached data for each language. It lists spaCy for all 19 languages, even though the client's own dispatch only uses spaCy for Spanish. This registry must continue to reflect the actual tokenizer used at cache time, not the pipeline's current preference.

The legacy pipeline is kept for backward compatibility with cached video data. New code should always use the unified pipeline.

---

## Fallback Behavior

When a language code is not found in `LEMMATIZER_REGISTRY`:

1. **ISO 639-1 → ISO 639-3 lookup**: e.g., `"no"` → `"nor"`, then retry
2. **_fallback_lemmatize()**: Regex-based word/punctuation split
   - Pattern: `[\w']+|[^\w\s']+` — splits on word boundaries, preserves apostrophes
   - Each word's surface form is used as its own lemma
   - No POS tagging, no pronunciation
   - Spaces are recovered

This means **every language gets some form of tokenization**, even if it's just regex word-splitting. The fallback handles ~140 additional languages beyond the explicitly registered ones.

---

## Endpoint Summary

| Endpoint | Method | Input | Output | Cache | Use Case |
|---|---|---|---|---|---|
| `/lemmatize-normalized` | POST | `{text, l2}` | Unified `{tokens}` | Disk | Per-line subtitles, on-the-fly |
| `/lemmatize-normalized/batch` | POST | `{texts[], l2}` | `{results[]}` | Disk | Reader blocks, multi-paragraph |
| `/lemmatize-video` | GET | `?video_id&lang` | Legacy `{md5: raw}` | Remote + local | Legacy video pre-cache (raw) |
| `/lemmatize-video-normalized` | GET | `?video_id&lang` | Unified `{md5: {tokens}}` | Remote + local | Video pre-load for TokenCache |

### Legacy Standalone Endpoints

For backward compatibility, each lemmatizer also has its own endpoint:

- `GET/POST /lemmatize-spacy` — spaCy lemmatizer (any spaCy language)
- `GET/POST /lemmatize-simple` — Simplemma lemmatizer (any Simplemma language)
- `GET/POST /lemmatize-lemmatization-lists` — Pre-computed lookup tables
- `GET/POST /lemmatize-chinese` — jieba (no lang param needed)
- `GET/POST /lemmatize-turkish` — Zeyrek (no lang param needed)
- `GET/POST /lemmatize-arabic` — Qalsadi (no lang param needed)
- `GET/POST /lemmatize-persian` — Hazm (no lang param needed)
- `GET/POST /lemmatize-japanese` — MeCab (no lang param needed)
- `GET/POST /lemmatize-korean` — Kiwi (no lang param needed)
- `GET/POST /lemmatize-russian` — pymorphy2 (no lang param needed)
- `GET/POST /lemmatize-burmese` — pyidaungsu (no lang param needed)

And inflection endpoints:
- `GET /inflect-pattern` — Pattern-based inflection
- `GET /inflect-pymorphy` — pymorphy2 inflection
- `GET /inflect-korean` — Korean inflection
- `GET /inflect-japanese` — Japanese inflection (supports optional `verb_type` param)

---

## Language → Tokenizer Quick Reference

For a comprehensive per-language mapping, see `lemmatize_unified.py:LEMMATIZER_REGISTRY`. Below is the condensed reference sorted by language:

| # | Language | ISO 639-1 | ISO 639-3 | Tokenizer | Pron. Support |
|---|---|---|---|---|---|
| 1 | Albanian | `sq` | `sqi` | Simplemma | No (Latin script) |
| 2 | Arabic | `ar` | `ara` | Qalsadi + Mishkal | Yes (Buckwalter/SAMPA) |
| 3 | Armenian | `hy` | `hye` | Simplemma | Yes (ISO 9985 romanization) |
| 4 | Asturian | `ast` | `ast` | Simplemma | No (Latin script) |
| 5 | Bulgarian | `bg` | `bul` | Simplemma | Yes (ISO 9 romanization) |
| 6 | Burmese | `my` | `mya` | pyidaungsu | No |
| 7 | Catalan | `ca` | `cat` | LemmatizationList | No (Latin script) |
| 8 | Chinese (Simplified) | `zh` | `zho` | jieba (lemmatize_han) | Yes (pinyin) |
| 9 | Chinese (Traditional) | `zh-Hant` | `zho` | jieba (lemmatize_han) | Yes (pinyin) |
| 9b | Cantonese | `yue` | `yue` | jieba + cccanto overlay | Yes (jyutping) |
| 9c | Other Han variants | `cmn nan hak wuu …` | — | jieba (lemmatize_han) | No |
| 9d | Thai / Khmer / Lao / Tibetan | `th km lo bo` | `tha khm lao bod` | th: PyThaiNLP `newmm`; km/lo/bo: ICU word break / regex | th: Paiboon+ (tone-marked); km/lo/bo: No |
| 10 | Croatian | `hr` | `hrv` | spaCy | No (Latin script) |
| 11 | Czech | `cs` | `ces` | Simplemma | No (Latin script) |
| 12 | Danish | `da` | `dan` | Simplemma | No (Latin script) |
| 13 | Dutch | `nl` | `nld` | Simplemma | No (Latin script) |
| 14 | English | `en` | `eng` | LemmatizationList | No (Latin script) |
| 15 | Estonian | `et` | `est` | Simplemma | No (Latin script) |
| 16 | Finnish | `fi` | `fin` | Simplemma | No (Latin script) |
| 17 | French | `fr` | `fra` | LemmatizationList | No (Latin script) |
| 18 | Galician | `gl` | `glg` | Simplemma | No (Latin script) |
| 19 | Georgian | `ka` | `kat` | Simplemma | Yes (ISO 9984 romanization) |
| 20 | German | `de` | `deu` | LemmatizationList | No (Latin script) |
| 21 | Greek | `el` | `ell` | Simplemma | Yes (ISO 843 romanization) |
| 22 | Hungarian | `hu` | `hun` | Simplemma | No (Latin script) |
| 23 | Icelandic | `is` | `isl` | Simplemma | No (Latin script) |
| 24 | Indonesian | `id` | `ind` | Simplemma | No (Latin script) |
| 25 | Irish | `ga` | `gle` | Simplemma | No (Latin script) |
| 26 | Italian | `it` | `ita` | LemmatizationList | No (Latin script) |
| 27 | Japanese | `ja` | `jpn` | MeCab | Yes (katakana) |
| 28 | Korean | `ko` | `kor` | Kiwi (kiwipiepy) | Yes (Revised Romanization) |
| 29 | Latin | `la` | `lat` | Simplemma | No (Latin script) |
| 30 | Latvian | `lv` | `lav` | Simplemma | No (Latin script) |
| 31 | Lithuanian | `lt` | `lit` | Simplemma | No (Latin script) |
| 32 | Macedonian | `mk` | `mkd` | Simplemma | Yes (ISO 9 romanization) |
| 33 | Malay | `ms` | `msa` | Simplemma | No (Latin script) |
| 34 | Manx | `gv` | `glv` | Simplemma | No (Latin script) |
| 35 | Norwegian Bokmål | `nb` | `nob` | Simplemma | No (Latin script) |
| 36 | Norwegian Nynorsk | `nn` | `nno` | Simplemma | No (Latin script) |
| 37 | Persian | `fa` | `fas` | Hazm + PersianG2p | Yes (Latin transliteration) |
| 38 | Polish | `pl` | `pol` | Simplemma | No (Latin script) |
| 39 | Portuguese | `pt` | `por` | LemmatizationList | No (Latin script) |
| 40 | Romanian | `ro` | `ron` | LemmatizationList | No (Latin script) |
| 41 | Russian | `ru` | `rus` | pymorphy2 | Yes (ISO 9 romanization) |
| 42 | Slovak | `sk` | `slk` | Simplemma | No (Latin script) |
| 43 | Slovenian | `sl` | `slv` | Simplemma | No (Latin script) |
| 44 | Spanish | `es` | `spa` | LemmatizationList | No (Latin script) |
| 45 | Swahili | `sw` | `swa` | Simplemma | No (Latin script) |
| 46 | Swedish | `sv` | `swe` | LemmatizationList | No (Latin script) |
| 47 | Tagalog | `tl` | `tgl` | Simplemma | No (Latin script) |
| 48 | Turkish | `tr` | `tur` | Zeyrek | No (Latin script, but has vowel harmony) |
| 49 | Ukrainian | `uk` | `ukr` | LemmatizationList | Yes (ISO 9 romanization) |

> **Japanese reading form in the UI**: this table's "Yes (katakana)" is the token `pronunciation` field MeCab returns. Ruby renders it as **hiragana furigana over the kanji only** — `katakanaToHiragana()` + `buildRuby()`, kana left unannotated — on web, mobile and the extension. The canonical ruby language list (which languages render a pronunciation guide, which do not) is [SPEC-136](../specs/136-ruby-pronunciation-guides.md).

> **Notable omissions from unified pipeline**: Klingon, Hebrew, Hindi, and ~150 other languages use the `_fallback_lemmatize` regex split. Han variants, Thai/Khmer/Lao/Tibetan, and Vietnamese are now registered (see Language Classes & Segmentation Ladder). Hindi is ruby-bearing and romanized now (`romanize_hi`, ISO 15919-style; see Romanization § Hindi Romanization Details), matching [SPEC-136](../specs/136-ruby-pronunciation-guides.md).

---

## ADR-0018: Tokenizer Preference Applied

Per [ADR-0018](../adr/0018-tokenizer-prefer-simplemma-over-spacy.md), the canonical preference order is **LemmatizationList > Simplemma > spaCy > BaseTokenizer**. ADR-0018 has been applied to the `LEMMATIZER_REGISTRY` above — the registry now reflects these preferences rather than routing all spaCy-capable languages to spaCy.

### Preference Rationale

- **Performance**: spaCy's full NLP pipeline (dependency parsing, NER) is unnecessary for simple lemma extraction, adding 10–50× latency. **Exception**: de/es/it re-enabled spaCy in trimmed form (parser/NER excluded) because the static lists cannot disambiguate POS; trimmed latency is ~14–21 ms per 200-token block vs 31–42 ms full (SPEC-057 §4.6).
- **Proven in production**: The Classic Nuxt app has been using Simplemma/LemmatizationList for 18 of 19 spaCy languages for years without user complaints.
- **Zero-runtime-cost**: LemmatizationList is a static dictionary lookup after initial load. Simplemma is a lightweight dictionary-based lemmatizer.

### Dedicated tokenizers (unchanged by ADR-0018)

These 8 languages use dedicated engines — the preference rule does not apply:

| Language | ISO 639-3 | Tokenizer |
|---|---|---|
| Arabic | `ara` | Qalsadi + Mishkal |
| Burmese | `mya` | pyidaungsu |
| Chinese | `zho` | jieba + pypinyin |
| Japanese | `jpn` | MeCab |
| Korean | `kor` | Kiwi (kiwipiepy) |
| Persian | `fas` | Hazm + PersianG2p |
| Russian | `rus` | pymorphy2 |
| Turkish | `tur` | Zeyrek |

### General-purpose languages (preference applied)

These 19 languages previously routed to spaCy are now dispatched as follows:

| # | Language | ISO 639-3 | spaCy | Simplemma | Lemm. List | **Currently Used** | spaCy Still Needed? |
|---|---|---|---|---|---|---|---|
| 1 | Catalan | `cat` | ✅ | ✅ | ✅ | **LemmatizationList** | No |
| 2 | Danish | `dan` | ✅ | ✅ | ❌ | **Simplemma** | No |
| 3 | German | `deu` | ✅ | ✅ | ✅ | **spaCy (trimmed)** | ⚠️ **Yes** |
| 4 | Greek | `ell` | ✅ | ✅ | ❌ | **Simplemma** | No |
| 5 | English | `eng` | ✅ | ✅ | ✅ | **LemmatizationList** | No |
| 6 | Spanish | `spa` | ✅ | ✅ | ✅ | **spaCy (trimmed)** | ⚠️ **Yes** |
| 7 | Finnish | `fin` | ✅ | ✅ | ❌ | **Simplemma** | No |
| 8 | French | `fra` | ✅ | ~~excluded~~ | ✅ | **LemmatizationList** | No |
| 9 | **Croatian** | `hrv` | ✅ | ❌ | ❌ | **spaCy** | ⚠️ **Yes** |
| 10 | Italian | `ita` | ✅ | ✅ | ✅ | **spaCy (trimmed)** | ⚠️ **Yes** |
| 11 | Lithuanian | `lit` | ✅ | ✅ | ❌ | **Simplemma** | No |
| 12 | Macedonian | `mkd` | ✅ | ✅ | ❌ | **Simplemma** | No |
| 13 | Norwegian Bokmål | `nob` | ✅ | ✅ | ❌ | **Simplemma** | No |
| 14 | Dutch | `nld` | ✅ | ✅ | ❌ | **Simplemma** | No |
| 15 | Polish | `pol` | ✅ | ✅ | ❌ | **Simplemma** | No |
| 16 | Portuguese | `por` | ✅ | ✅ | ✅ | **LemmatizationList** | No |
| 17 | Romanian | `ron` | ✅ | ✅ | ✅ | **LemmatizationList** | No |
| 18 | Swedish | `swe` | ✅ | ✅ | ✅ | **LemmatizationList** | No |
| 19 | Ukrainian | `ukr` | ✅ | ✅ | ✅ | **LemmatizationList** | No |

**Simplemma exclusions** (from Classic Nuxt `tokenizer-factory.js`, carried forward by ADR-0018):

| Code | Language | Reason | Fallback |
|---|---|---|---|
| `cym` | Welsh | Apostrophe handling broken in Simplemma | LemmatizationList |
| `hin` | Hindi | Simplemma breaks too many words | spaCy or BaseTokenizer |
| `fra` | French | Simplemma fails to lemmatize verbs | LemmatizationList |

Of the 19 spaCy languages, **Croatian (`hrv`, full pipeline) and
de/es/it (`deu`/`spa`/`ita`, trimmed pipeline) still require spaCy** —
Croatian has no Simplemma or LemmatizationList coverage, and de/es/it need
POS-aware lemmatization that the static lists cannot provide (SPEC-057
§4.6). For the other 16, spaCy is not used as the primary tokenizer.

### Simplemma-only languages (unchanged)

These 21 languages only have Simplemma available among the general-purpose tokenizers:

`ast`, `bul`, `ces`, `est`, `gle`, `glg`, `glv`, `hun`, `hye`, `ind`, `isl`, `kat`, `lat`, `lav`, `msa`, `nno`, `slk`, `slv`, `sqi`, `swa`, `tgl`

---

## Dependencies

| Tokenizer | Python Package | Notes |
|---|---|---|
| Chinese | `jieba`, `pypinyin` | Pure Python |
| Japanese | `mecab-python3` | Requires libmecab-dev system library |
| Korean | `kiwipiepy` | Pure Python bindings over C++ core; LGPL-3.0; replaces konlpy/Java 17 |
| Russian | `pymorphy2` | Pure Python |
| Arabic | `qalsadi`, `mishkal`, `pyarabic` | Pure Python |
| Persian | `hazm`, `PersianG2p` | Pure Python |
| Turkish | `zeyrek` | Pure Python |
| Burmese | `pyidaungsu` | Pure Python |
| spaCy (22 langs) | `spacy` + per-lang model packages | GPU-accelerated via `spacy.prefer_gpu()`. Croatian (`hrv`) runs the full pipeline; de/es/it run trimmed (`exclude=("parser","ner")`, cache `spacy-trim-v2`) per SPEC-057 §4.6. |
| Simplemma (27 langs) | `simplemma` | Pure Python. Preferred over spaCy per ADR-0018. |
| LemmatizationList (24 langs) | None (TSV files) | Pre-computed lookup tables at `data/lemmatization-lists/`. Highest-priority general-purpose tokenizer per ADR-0018. |
| Vietnamese | `pyvi` | Pure Python; MIT |

---

## Relevant Documents

- **ADR-0008**: Online/offline hybrid dictionary (tokenization feeds dictionary lookups)
- **ADR-0018**: Tokenizer selection — prefer Simplemma/LemmatizationList over spaCy
- **ARCH-004**: Python dictionary database schema (dictionary lookups consume tokenized text)
- **SPEC-013**: Mobile offline dictionary (mobile app consumes server tokenization)
- **SPEC-139**: Server lemma validation and multi-analysis corrections (read-path correction layer)
- **ARCH-038**: Inflectors — forward form generation (why inflectors are not a validity lexicon)
