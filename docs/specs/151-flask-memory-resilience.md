# Flask Memory Resilience

## Metadata
- **Spec ID**: SPEC-151
- **Feature**: Production Flask memory-pressure recovery and bounded language-model retention
- **Status**: Whisper retirement and two-model spaCy cap deployed; production monitoring
- **Created**: 2026-12-24
- **Scope**: Flask service, Gunicorn workers, deployment and monitoring
- **Related**: [ARCH-029 — Production Deployment Runbook](../arch/029-production-deployment-runbook.md), [SPEC-029 — Caption Normalization](029-caption-normalization.md), [SPEC-057 — Alternative Tokenizers](057-alternative-tokenizers-difficult-l2s.md), [SPEC-150 — Speech and Continuous Reading](150-continuous-reading-speech.md)

## Incident and evidence

On December 24 the production VPS (4 GB plan, two vCPU, no swap) became
unresponsive to HTTP and SSH despite the frontend remaining healthy. The
hosting panel reported 173.4% RAM usage with Auto-Boost active, low CPU, and
roughly half-full storage. Access logs did not show a final request surge;
completed requests fell sharply before the failure. Retained Gunicorn logs
recorded simultaneous worker timeouts at 08:56:33 PST and one SIGKILL with
an explicit possible out-of-memory warning. Kernel journal access is restricted
on the managed host, so the exact OOM-killed process and per-process memory
at the time of failure cannot be established after reboot.

The owner rebooted the VPS. HTTP recovered (200); Gunicorn was already
using approximately 3.8 GiB within four minutes, with three gthread workers
and four threads each. Workers had already been recycling near 1,000 requests
with jitter; recycling alone did not prevent the outage.

## 1. Retire unused local Whisper ASR

The Classic admin transcription route `GET /transcribe-youtube` was the only
caller of `whisper.load_model("base")`. No current application callsites were
found and there were zero calls in a sampled 14-hour production access log;
the owner confirmed the legacy feature is no longer used. However
`app_youtubecaptions.py` globally imported Whisper, bringing PyTorch, NVIDIA
libraries and associated dependencies into all three workers at import time.

- Retire that endpoint with HTTP 410 and a clear error, and remove its local
  audio-download/transcription helper and eager Whisper import.
- Remove `openai-whisper` from the application requirements. Do not uninstall
  shared dependencies blindly: other optional ML packages may import PyTorch
  on their own, and removing an installed package is not necessary to stop
  the retired code from importing it.
- Ordinary YouTube caption retrieval, LLM normalization and separate
  `POST /sync-srt` alignment remain unchanged. Giggy TTS is unrelated.
- Regression test: fresh Flask app import does not import Whisper and the
  legacy route returns 410; existing caption/cache regressions continue to pass.

Local cold Flask import: 562 MiB peak with the eager Whisper import vs 404 MiB
without (28% reduction); neither Whisper nor PyTorch loaded after removal.
28 focused tests passed.

Deployed isolated backend hotfix `824dd41` on 2026-12-24 with owner approval,
then restarted Gunicorn (not the VPS). HTTP 200, retired route 410, all three
workers retained. Immediately before restart Gunicorn cgroup memory was
4.68 GiB; immediately after it was 1.00 GiB, aggregate worker PSS ~1.05 GiB,
and none of the three mapped Whisper/PyTorch. Cold vs warm is not an
apples-to-apples measurement of savings: follow-up warm-traffic monitoring
is required. The unrelated reader-speech queue changes were not deployed.

## 2. Bounded spaCy pipeline cache

spaCy pipelines are already lazy-loaded. Previously each process retained
every loaded pipeline in a dictionary forever (until worker recycling).
The active unified tokenizer primarily uses spaCy for German, Spanish,
Italian, Croatian and Hindi; additional direct legacy endpoints can load
other supported pipelines. Keep existing model choice, trimmed pipelines,
lemmatizer outputs and persistent result-cache semantics unchanged.

- Initial pilot: three. Revised owner-approved default **two retained pipelines per process**, configurable
  via `LP_SPACY_MODEL_CACHE_SIZE` (positive integer; invalid text defaults
  to two, nonpositive integers clamp to one).
- LRU by package and excluded components: promote on hit, evict the least
  recent entry before a new cold load. Norwegian aliases and Hindi's
  multilingual fallback share their identical pipeline. Preserve trimmed
  de/it/es pipeline identities and cache namespace.
- A per-process lock serializes cache mutations and cold model loads, avoiding
  duplicate simultaneous loads and generation bursts. Model execution is
  outside the lock; callers keep their own reference so eviction cannot
  invalidate an in-flight request. A failed load is not cached.
- Log model package, resident count, capacity and cold load duration, never
  user text or identifiers. Retention bound is not a strict process RSS
  limit: in-flight references, shared libraries, native allocator retention
  and other caches remain. Keep Gunicorn worker recycling as a backstop.
- Owner approved deployment after local validation on December 24.

### Local acceptance measurements

Same eight synthetic passages across Spanish, German, Italian, Croatian,
Hindi, French, English and Portuguese on the Mac mini, fresh processes,
uncached lemmatization. Capacity 99 approximates previous unbounded cache;
capacity 3 was the initial pilot and capacity 2 is the revised pilot. Output hashes matched and the reloaded Spanish
output was identical.

| Metric | Unbounded (99) | Bounded (3) | Bounded (2) |
|---|---:|---:|---:|
| Retained model count | 8 | 3 | 2 |
| First-pass final RSS (MiB) | 1,174 | 849 | 742 |
| Peak RSS (MiB) | 1,174 | 937 | 907 |
| First-pass total (s) | 6.04 | 6.36 | 6.09 |
| Warm call (ms, mean of 10) | 1.13 | 1.22 | 1.20 |
| Spanish revisit (ms) | 1 | 154 | 157 |

This demonstrates lower resident and peak RAM with comparable warm latency
and the expected cold reload cost. 42 focused tests passed, including the revised two-model default (LRU promotion,
aliases, concurrent loads, failure recovery and existing lemma correctness).
The running local Flask instance auto-reloaded. Six single requests (es, de,
it, hr, hi, es again) plus one Spanish batch returned HTTP 200. Live logs
confirmed eviction on the fourth and fifth distinct pipelines, and Spanish
reloaded in 208 ms with exactly three retained entries. Linux steady-state
PSS and request latency still require observation.

### Owner-led reader validation and two-model decision

With the initial three-model cache, the owner read Spanish, German, Italian,
French and Croatian on the local site, then Spanish again. French uses a
lemmatization list, not spaCy; Russian uses PyMorphy. Croatian evicted
Spanish (227 ms load), and returning to Spanish evicted German (202 ms load).
All observed reader batch requests returned 200.

New local result-cache files written over the previous seven days on the VPS:
Spanish 3,687; German 2,486; Italian 1,361; Croatian 207; Hindi 42.
The three common languages account for 96.8% of these files, a proxy for
uncached lemmatization work rather than exact request counts or cache hits.
The owner directed a two-model cap without language-specific worker pools:
ordinary Gunicorn routes requests to any available worker, and affinity
would introduce uneven worker load. Three workers now retain at most six
cached pipelines in total (in-flight references may temporarily exceed this).
The two-model benchmark improved final RSS by another 107 MiB (12.6%) compared
with the three-model pilot. Local HTTP es/de/it/es sequence returned 200 with
exactly two retained models, evicting Spanish and then German.

Simulated local Flask traffic: 60 concurrent batch HTTP requests (four
threads, two new synthetic text items per request) in a seeded mixed
sequence of es 28, de 19, it 11, hr 1 and hi 1. All 60 returned 200 with
both results. Wall time 20.28 s, median 1,193 ms, p95 2,868 ms, maximum
3,142 ms. Logs showed 47 model loads/evictions, never exceeding two retained
pipelines. This intentionally interleaved uncached workload exposes reload
cost; it is not a measured production traffic trace or production SLA.
Monitor cold load rate and latency alongside RAM; ordinary sustained reading
of a single language benefits from model and persistent result-cache reuse.

A production warm reading before the spaCy pilot deployment was 4.72 GiB
Gunicorn cgroup memory, despite no Whisper/PyTorch mappings. The cold-start
improvement alone did not prevent warm memory growth; no specific other
cache has yet been established as the sole cause. This supports testing
the separate bounded spaCy change and tracking steady-state memory.

### Production rollout (2026-12-24)

Owner authorized the isolated two-model rollout after local simulation.
Backend commit `2b4cba5` deployed, with one Gunicorn restart. The unrelated
reader-speech code remained local. Before restart, warm service memory was
3.86 GiB (earlier warm observation 4.72 GiB). After restart, HTTP recovered to
200, the retired route still returned 410, all three workers ran, and cold
service memory was 1.09 GiB. A synthetic Spanish lemmatization returned 200;
the live log confirmed capacity=2, resident=1 and 569 ms cold load. During
early warming service memory reached 2.54 GiB. Continue read-only monitoring
through the day; do not interpret cold-start readings as steady-state limits.

## 3. Operational follow-through

- Inspect host and workers after traffic warms: free/available memory,
  Gunicorn cgroup memory and aggregate PSS (not summed RSS, which double-counts
  shared pages), worker recycle/timeout/SIGKILL events, and HTTP health.
- Compare like-for-like warm time windows; inspect traffic volumes and cold
  model load timings. Continue using three workers unless evidence points to
  need for fewer; no paid plan upgrade without owner approval.
- Investigate other per-process caches and native allocator retention if
  pressure recurs. Consider separate worker processes for heavy batch tasks,
  capacity tuning and alerting before plan upgrades.
