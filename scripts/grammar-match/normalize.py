"""Normalisation for HSK grammar-pattern matching (SPEC-116, item 1).

The 2025 syllabus and the 2010 pattern bank write the same idea four different
ways. This module reduces both to one comparable skeleton.

    2025 cell                        2010 pattern
    ----------------------------------------------
    即使……，也……                     即使*也*
    无论……，都/也……                  无论*都|不管*都
    才4、就5、并1                     才 V/A
    为了……而……                       为了 V1 而 V2

Every step below exists because of a concrete failure observed on
2026-11-29; the comments say which.
"""

from __future__ import annotations

import re

from common import PLACEHOLDER

CJK = r"\u4e00-\u9fff"

# Latin stand-ins for constituents: V, N, A, S, S1, V2, Q, X, TIME, DURATION...
# The trailing `[0-9]*` is load-bearing: it keeps `V1` a *single* placeholder
# instead of leaving a bare `V` behind.
_LATIN_PLACEHOLDER = re.compile(r"[A-Za-z]+[0-9]*")

# The 2010 bank writes numerals as `#` (`上 #`, `# 左右`, `第 # M N`). It is a
# placeholder like `*`; leaving it out of this pattern made such rows normalise
# to a bare word (`上 #` -> `上`), which is how `上、下、里、外` wrongly matched
# "over #" on 2026-11-29.
#
# A run of ellipsis/asterisk/# forms, possibly mixed (`……*`), is one slot.
# Applied after the Latin substitution so `V……` also collapses to one slot.
# It deliberately does NOT collapse across punctuation: `N & N` keeps its two
# slots (`§§`), which is what the 2010 bank distinguishes.
_PLACEHOLDER_RUN = re.compile(r"(?:……|…|⋯|\.\.\.|\*|#|" + PLACEHOLDER + r")+")

# Keep only content characters and the placeholder marker. This also removes
# the 2025 disambiguation digits (`才4` -> `才`); a dedicated digit step would
# be dead code, because nothing but CJK and § survives this filter.
_KEEP = re.compile(rf"[^{CJK}{PLACEHOLDER}]")

# Alternative separators: 2025 uses '/', the source also contains '／'.
_SLASHES = re.compile(r"[/／]")

_CJK_RUN_END = re.compile(rf"[{CJK}]+$")
_CJK_RUN_START = re.compile(rf"[{CJK}]+")

# Parentheticals mark optional or explanatory material: （没）有什么（好）X的.
_PAREN = re.compile(r"[（(][^）)]*[）)]")


def normalize(text: str) -> str:
    """Reduce a grammar-pattern cell to its comparable skeleton."""
    # (b) V/N/A/S1/Q/X/DURATION/CLAUSE -> § (digits consumed with the letters)
    text = _LATIN_PLACEHOLDER.sub(PLACEHOLDER, text)

    # (a) `……`, `*`, `...` and mixtures -> one § per slot
    text = _PLACEHOLDER_RUN.sub(PLACEHOLDER, text)

    # (d) drop punctuation, brackets, spaces and disambiguation digits
    return _KEEP.sub("", text)


def _resolve_slashes(cell: str, depth: int = 0) -> list[str]:
    """Expand an inline `X/Y` alternative into its two readings.

    Splitting the whole cell on `/` is wrong: in `无论……，都/也……` the two
    alternatives *share* the trailing `……`, so the split has to delete one
    adjacent CJK word and the slash, keeping everything else.
    """
    if depth > 3:
        return [cell]

    m = _SLASHES.search(cell)
    if not m:
        return [cell]

    pos = m.start()
    left_m = _CJK_RUN_END.search(cell[:pos])
    right_m = _CJK_RUN_START.match(cell[pos + 1:])
    left = left_m.group(0) if left_m else ""
    right = right_m.group(0) if right_m else ""

    if not left and not right:
        # Nothing word-like to choose between; just drop the slash.
        return _resolve_slashes(cell[:pos] + cell[pos + 1:], depth + 1)

    out: list[str] = []
    if right:  # keep the left reading: delete the slash and the right word
        out.extend(_resolve_slashes(cell[:pos] + cell[pos + 1 + len(right):], depth + 1))
    if left:   # keep the right reading: delete the left word and the slash
        out.extend(_resolve_slashes(cell[:pos - len(left)] + cell[pos + 1:], depth + 1))
    return out


def cjk_only(normalized: str) -> str:
    """Strip placeholders; the Chinese content sequence, used for similarity."""
    return re.sub(rf"[^{CJK}]", "", normalized)


def variants(cell: str) -> list[str]:
    """Normalised variants of a cell, most-specific first.

    A cell like `无论……，都/也……` yields the whole form plus each reading of the
    slash, because the 2010 bank lists those alternatives as separate rows
    (`无论*都`, `不管*都`).
    """
    raw: list[str] = [cell]

    # Parenthetical expansions: keep and drop the bracketed part.
    if _PAREN.search(cell):
        raw.append(_PAREN.sub("", cell))

    out: list[str] = []
    for base in raw:
        out.append(base)  # as written; normalize() drops the slash itself
        out.extend(_resolve_slashes(base))

    seen: set[str] = set()
    ordered: list[str] = []
    for v in out:
        key = normalize(v)
        if key and key not in seen:
            seen.add(key)
            ordered.append(key)
    return ordered


def row_variants(row: dict) -> list[str]:
    """Candidate skeletons for one 2010 row.

    ``pattern`` is the wildcard form and the true join key; ``structure`` is
    prose (`无论/不管 Q 都`) and is kept as a fallback candidate.
    """
    cells: list[str] = []
    pattern = (row.get("pattern") or "").strip()
    if pattern:
        cells.extend(p for p in pattern.split("|") if p.strip())
    if (row.get("structure") or "").strip():
        cells.append(row["structure"])

    seen: set[str] = set()
    ordered: list[str] = []
    for cell in cells:
        for v in variants(cell):
            if v not in seen:
                seen.add(v)
                ordered.append(v)
    return ordered
