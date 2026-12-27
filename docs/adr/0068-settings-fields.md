# ADR-0068 — Reconcile settings by field

## Metadata

- **Date** 2026-12-27
- **Status** Accepted

A single legacy write reset three unrelated preferences and removed five languages.
Refreshing before a full write still races other devices. Retain the ADR-0037
settings row and ADR-0040 durable delivery principles. Serialize writers on the
account row, including first creation. Store per-path edit clocks separately
from the client snapshot. Order by original edit milliseconds then stable ID,
never retry time. Clock skew can decide concurrent edits incorrectly. Return
conflicts explicitly and let a fresh deliberate edit supersede them.

[Spec](../specs/155-settings-fields.md) supersedes whole-object reconciliation
in ARCH-011 and SPEC-053. Classic remains independent.
