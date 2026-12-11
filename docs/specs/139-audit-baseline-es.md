# SPEC-139 lemma audit — es baseline

- **Generated**: 2026-12-11T23:44:13+00:00
- **Model**: `es_core_news_sm 3.7.0` (ISO `spa`, trimmed spaCy: tagger + morphologizer + lemmatizer)
- **Surfaces**: 491,547
- **Elapsed**: 152.0 s
- **Method**: engine lemma is invalid when it is absent from the TSV lemma
  column, absent from the Spanish Wiktionary headwords (236,556),
  **and** has wordfreq zipf < 0.5; F2 requires
  `ADJ` + `VerbForm=Part` and a verb-shaped TSV mapping. TSV lexicon:
  67,739 lemmas.


> **Status**: baseline candidate report for SPEC-139 task 1. This is a review
> queue, **not** a user-facing defect rate. The raw F1 count is dominated by
> rare vocabulary where the model is unreliable; the frequency table and the
> common-word list are the actionable parts.

## Read this first

- 491,547 Spanish surfaces, one pass with the same trimmed model the server
  uses; 152 s wall clock.
- **F1 = 292,996 candidates (59.6%)**, but **276,690 are zipf < 0.5** — rare
  words the model mangles (`abalaustrar → abalaustracer`). The common-word
  buckets are far lower: **2.2% at zipf 4–5**, **1.0% at 5+**.
- **F2 = 31,362 candidates (6.4%)** — the highest-confidence queue (participle
  + TSV verb mapping); only **9** are already covered.
- The current `es.json` (61 entries) covers **41 F1 + 9 F2** of this wider set.
- The common-word F1 list mixes real misses (`quieres`, `podrás`) with
  POS-mistagged nouns (`precio`, `tienda` → fabricated `tiendar`). A `primary`
  replacement of a valid noun would be wrong; every row needs review.

## Summary

| Class | Count | Rate | Already in `es.json` |
|---|---:|---:|---:|
| F1 — invalid engine lemma | 292,996 | 59.61% | 41 / 292,996 |
| — F1 invalid lemma | 288,788 | — | — |
| — F1 surface-as-lemma | 4,208 | — | — |
| F2 — participle missing verb | 31,362 | 6.38% | 9 / 31,362 |
| Existing entries | 61 | — | — |

POS distribution: `{"ADJ": 83183, "ADV": 3520, "NOUN": 142430, "VERB": 237650, "DET": 713, "AUX": 6077, "PROPN": 8484, "INTJ": 383, "PRON": 1117, "PUNCT": 47, "NUM": 7009, "CCONJ": 49, "SCONJ": 165, "ADP": 528, "SYM": 53, "X": 11, "PART": 1}`

## F1 by surface frequency (wordfreq zipf)

| Bucket | Surfaces | F1 | Rate |
|---|---:|---:|---:|
| <0.5 | 393,521 | 276,690 | 70.3% |
| 0.5-2 | 47,713 | 10,176 | 21.3% |
| 2-3 | 32,304 | 4,905 | 15.2% |
| 3-4 | 13,919 | 1,143 | 8.2% |
| 4-5 | 3,547 | 78 | 2.2% |
| 5+ | 416 | 4 | 1.0% |

The candidate rate is concentrated in rare vocabulary. `common_f1` below is the
useful work queue; the raw F1 count is not a user-facing defect rate.

## Most common F1 surfaces

| Surface | Engine lemma | POS | surface zipf |
|---|---|---|---:|
| `quieres` | `quieres` | VERB | 5.3 |
| `precio` | `precio` | VERB | 5.2 |
| `santa` | `santar` | VERB | 5.1 |
| `vaya` | `vaya` | VERB | 5.1 |
| `informe` | `informir` | VERB | 4.9 |
| `afuera` | `afuero` | ADJ | 4.8 |
| `acabo` | `acabo` | VERB | 4.8 |
| `tienda` | `tiendar` | VERB | 4.7 |
| `deje` | `deje` | VERB | 4.7 |
| `debo` | `debo` | AUX | 4.7 |
| `vuelo` | `vuelo` | VERB | 4.6 |
| `quedado` | `quedado` | VERB | 4.6 |
| `carretera` | `carreterar` | VERB | 4.6 |
| `encontré` | `encontré` | VERB | 4.6 |
| `hiciste` | `hiciste` | AUX | 4.6 |
| `loca` | `locar` | VERB | 4.6 |
| `pongo` | `pongo` | VERB | 4.5 |
| `torre` | `torrir` | VERB | 4.5 |
| `huevo` | `huevir` | VERB | 4.5 |
| `cristina` | `cristín` | ADJ | 4.5 |
| `deberíamos` | `debeer` | AUX | 4.5 |
| `secretaría` | `secretacer` | VERB | 4.5 |
| `estuviera` | `estuviera` | AUX | 4.5 |
| `digan` | `digar` | VERB | 4.4 |
| `podrás` | `podrás` | VERB | 4.4 |

## F1 random sample

| Surface | Engine lemma | Reason | POS | wordfreq | TSV lemmas | Corrected |
|---|---|---|---|---:|---|
| `lucubrarías` | `lucubraría` | invalid_lemma | NOUN | 0.0 | lucubrar | no |
| `palotead` | `palotead` | invalid_lemma | ADJ | 0.0 | palotear | no |
| `aligustres` | `aligustr` | invalid_lemma | NOUN | 0.0 | aligustre | no |
| `empotrerare` | `empotrerare` | invalid_lemma | NOUN | 0.0 | empotrerar | no |
| `sofistiqué` | `sofistiqué` | invalid_lemma | INTJ | 0.0 | sofisticar | no |
| `resistiera` | `resistierar` | invalid_lemma | VERB | 0.0 | resistir | no |
| `moqueteadas` | `moqueteada` | invalid_lemma | NOUN | 0.0 | moquetear | no |
| `escarcearíais` | `escarcearíai` | invalid_lemma | NOUN | 0.0 | escarcear | no |
| `remadora` | `remadoro` | invalid_lemma | ADJ | 0.0 | remador | no |
| `imposibilitéis` | `imposibilitéi` | invalid_lemma | NOUN | 0.0 | imposibilitar | no |
| `despanchurran` | `despanchurran` | invalid_lemma | VERB | 0.0 | despanchurrar | no |
| `silabarán` | `silabacer` | invalid_lemma | VERB | 0.0 | silabar | no |
| `complotaras` | `complotara` | invalid_lemma | NOUN | 0.0 | complotar | no |
| `enladrilladoras` | `enladrilladora` | invalid_lemma | NOUN | 0.0 | enladrillador | no |
| `compulsará` | `compulsacer` | invalid_lemma | VERB | 0.0 | compulsar | no |
| `barbullábamos` | `barbullábar` | invalid_lemma | VERB | 0.0 | barbullar | no |
| `embotellaran` | `embotellarar` | invalid_lemma | VERB | 0.0 | embotellar | no |
| `tramontaríamos` | `tramontaríar` | invalid_lemma | VERB | 0.0 | tramontar | no |
| `contactaremos` | `contactarer` | invalid_lemma | VERB | 0.0 | contactar | no |
| `espicharán` | `espichacer` | invalid_lemma | VERB | 0.0 | espichar | no |
| `bieldáis` | `bieldáis` | invalid_lemma | VERB | 0.0 | bieldar | no |
| `asará` | `asacer` | invalid_lemma | VERB | 0.0 | asar | no |
| `focenses` | `focens` | invalid_lemma | NOUN | 0.0 | focense | no |
| `regañaríais` | `regañaríai` | invalid_lemma | ADJ | 0.0 | regañar | no |
| `blasonáremos` | `blasonárer` | invalid_lemma | VERB | 0.0 | blasonar | no |
| `horripile` | `horripile` | invalid_lemma | NOUN | 0.0 | horripilar | no |
| `pinzaríais` | `pinzaríais` | invalid_lemma | NOUN | 0.0 | pinzar | no |
| `estructuraras` | `estructurara` | invalid_lemma | NOUN | 0.0 | estructurar | no |
| `desgajaríamos` | `desgajaríar` | invalid_lemma | VERB | 0.0 | desgajar | no |
| `viltrotead` | `viltrotead` | invalid_lemma | VERB | 0.0 | viltrotear | no |
| `rembolsareis` | `rembolsareis` | invalid_lemma | VERB | 0.0 | rembolsar | no |
| `preelegirías` | `preelegiría` | invalid_lemma | NOUN | 0.0 | preelegir | no |
| `sustraeréis` | `sustraeréis` | invalid_lemma | ADV | 0.0 | sustraer | no |
| `enamoricaríais` | `enamoricaríai` | invalid_lemma | ADJ | 0.0 | enamoricar | no |
| `apomazo` | `apomazo` | invalid_lemma | NOUN | 0.0 | apomazar | no |
| `vaqueriza` | `vaquerizar` | invalid_lemma | VERB | 0.0 | vaquerizo | no |
| `achiguarías` | `achiguaría` | invalid_lemma | NOUN | 0.0 | achiguar | no |
| `bambalearías` | `bambalearía` | invalid_lemma | NOUN | 0.0 | bambalear | no |
| `mesenquimáticas` | `mesenquimática` | invalid_lemma | NOUN | 0.0 | mesenquimático | no |
| `abajará` | `abajacer` | invalid_lemma | VERB | 0.0 | abajar | no |

## F2 random sample

| Surface | Engine lemma | Verb | Corrected |
|---|---|---|---|
| `grajeadas` | `grajeada` | `grajear` | no |
| `endoselado` | `endoselado` | `endoselar` | no |
| `rembolsado` | `rembolsado` | `rembolsar` | no |
| `sacarificada` | `sacarificado` | `sacarificar` | no |
| `descombrados` | `descombrado` | `descombrar` | no |
| `compelida` | `compelido` | `compeler` | no |
| `pampeados` | `pampeado` | `pampear` | no |
| `descamisada` | `descamisado` | `descamisar` | no |
| `moldados` | `moldado` | `moldar` | no |
| `salpimentados` | `salpimentado` | `salpimentar` | no |
| `ahorrarais` | `ahorrarai` | `ahorrar` | no |
| `bregad` | `bregad` | `bregar` | no |
| `toldada` | `toldado` | `toldar` | no |
| `estrujada` | `estrujado` | `estrujar` | no |
| `chapeada` | `chapeado` | `chapear` | no |
| `colectivizada` | `colectivizado` | `colectivizar` | no |
| `recondenabais` | `recondenabai` | `recondenar` | no |
| `aspados` | `aspado` | `aspar` | no |
| `reconciliadas` | `reconciliada` | `reconciliar` | no |
| `escamondabais` | `escamondabai` | `escamondar` | no |
| `embarullada` | `embarullado` | `embarullar` | no |
| `amonestado` | `amonestado` | `amonestar` | no |
| `alumbrada` | `alumbrado` | `alumbrar` | no |
| `desbarajustados` | `desbarajustado` | `desbarajustar` | no |
| `sedados` | `sedado` | `sedar` | no |
| `enjugada` | `enjugado` | `enjugar` | no |
| `trizadas` | `trizada` | `trizar` | no |
| `encorsetados` | `encorsetado` | `encorsetar` | no |
| `apencado` | `apencado` | `apencar` | no |
| `desafinadas` | `desafinada` | `desafinar` | no |
| `escudillada` | `escudillado` | `escudillar` | no |
| `denigradas` | `denigrada` | `denigrar` | no |
| `mordiscaríais` | `mordiscaríais` | `mordiscar` | no |
| `argamasados` | `argamasado` | `argamasar` | no |
| `escenificadas` | `escenificada` | `escenificar` | no |
| `descolonizada` | `descolonizado` | `descolonizar` | no |
| `reexportaríais` | `reexportaríai` | `reexportar` | no |
| `transistorizada` | `transistorizado` | `transistorizar` | no |
| `ericé` | `ericé` | `erizar` | no |
| `canalizaríais` | `canalizaríai` | `canalizar` | no |

## Reading the report

- **F1 is a candidate list, not a verdict.** Validity is checked against the
  TSV lemma column **and** the 236,556 Spanish Wiktionary headwords, with
  wordfreq zipf < 0.5 as the floor. Wiktionary still lacks many inflected
  forms, so every row needs review before it becomes a `primary` entry.
- **F2 is high-confidence** when the verb comes from the TSV mapping; it still
  needs the “keep the adjective first” shape (`export_primary` + `add`).
- **F3 is manual only** — see SPEC-139 § Manual F3 curation.
- **Do not auto-apply** `candidates.json`; it is input to the audit workflow.

## Next steps

1. **F2 first** — 31,362 candidates, high confidence. Group by verb family and
   add `add` entries with `export_primary` on the adjective (one entry per
   surface; the audit candidate JSON has the mapping).
2. **F1 zipf ≥ 4** — 82 rows (78 in 4–5, 4 in 5+). Hand-review; these are the
   common words a learner will actually tap.
3. **F1 zipf 3–4** — 1,143 rows; batch-review by verb/word family.
4. **Do not bulk-apply zipf < 0.5** — 276,690 rows, dominated by the model's
   rare-verb noise; a correction there is low value and high review cost.
5. **Improve the lexicon** — the TSV + Wiktionary combination still misses
   inflected forms; a dedicated lemma list (or Wiktionary form extraction)
   would sharpen F1 before scaling to other languages.
6. **Tool filters** — `--limit` exists; a `--min-zipf`/`--only-f2` filter would
   make the queue sliceable without post-processing the candidate JSON.

## Reproduce

```bash
cd zerotohero-python-server
python3.10 scripts/audit_lemma_corrections.py --l2 es \
  --out reports/lemma-audit-es.md
```
