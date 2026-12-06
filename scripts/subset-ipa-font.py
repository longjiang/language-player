#!/usr/bin/env python3.10
"""Build the phonetic (IPA) webfont subset from SIL's Andika — SPEC-131 / ADR-0059.

Why this exists
---------------
Every dictionary card typesets its phonetic reading (IPA, pinyin, jyutping,
romaji) in a text face. Inter — the app's Latin UI face — is not an IPA font:
it has no `GPOS` mark-to-base anchor for `ɔ` (U+0254) or `œ` (U+0153), so the
French nasals `kɔ.lɔ̃b` (colombe) and `bʁœ̃` (brun) are drawn with the tilde
*after* the vowel, and it ships no glyph for `ꜜ` (U+A71C, Japanese pitch
downstep), `̚` (U+031A, unreleased) or `̩` (U+0329, syllabic). Andika (SIL,
sans-serif, OFL 1.1) covers all of it, including the tone letters ˥–˩.

Licensing — why the family is renamed
------------------------------------
Andika's OFL 1.1 declaration reserves the font names "Andika" and "SIL"
(name ID 13). Subsetting is a modification, and OFL §3 forbids using a
Reserved Font Name in a modified version, so the subset is renamed to
"LP Phonetic" here. The copyright and license notices are retained (OFL §5).
The full license text lives next to each emitted asset as OFL_LPPhonetic.txt.

The source file is deliberately NOT vendored: it is a 654 KB upstream release
that only this script consumes. Fetch it once from SIL and pass it in.

    # https://software.sil.org/andika/download/ (Andika 6.101)
    python3.10 scripts/subset-ipa-font.py --source ~/Downloads/Andika-Regular.ttf

Outputs (all generated; never edit by hand)
-------------------------------------------
    apps/web/src/app/fonts/LPPhonetic-Regular.woff2          (next/font/local)
    apps/mobile/assets/fonts/LPPhonetic-Regular.ttf          (expo-font)
    apps/chrome-extension/fonts/LPPhonetic-Regular.woff2     (content.css)

`--check` regenerates into a temp dir and compares bytes, so CI or a reviewer
can prove the committed assets match the script.
"""
from __future__ import annotations

import argparse
import hashlib
import os
import shutil
import sys
import tempfile

from datetime import datetime, timezone

from fontTools import subset
from fontTools.ttLib import TTFont

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# fontTools stamps `head.modified` with "now" on every save, which would make
# each build differ. Pin both timestamps so `--check` can compare bytes.
_EPOCH_1904 = datetime(1904, 1, 1, tzinfo=timezone.utc)
_FIXED_TIME = int((datetime(2026, 12, 1, tzinfo=timezone.utc) - _EPOCH_1904).total_seconds())

FAMILY = 'LP Phonetic'
STYLE = 'Regular'

# Latin + punctuation (the reading itself, its brackets and stress marks) and
# every block IPA transcriptions draw on: IPA Extensions, Spacing Modifier
# Letters (ʰ ʲ ː ˥–˩), Combining Diacritical Marks (̃ ̚ ̩), Phonetic Extensions
# (ᵻ ᴥ ᵊ), Latin Extended Additional (Vietnamese ẹ ộ), Modifier Tone Letters (ꜜ ᷄).
UNICODES = ','.join([
    'U+0020-007E',   # basic Latin + ASCII punctuation
    'U+00A0-00FF',   # Latin-1 (œ æ ø ñ ü ã õ)
    'U+0100-017F',   # Latin Extended-A (ā ē ǖ)
    'U+0180-024F',   # Latin Extended-B (ɨ ʉ ǝ)
    'U+0250-02AF',   # IPA Extensions (ɐ ɑ ɔ ɕ ɛ ɤ ɥ ɯ ɲ ʂ ʃ ʊ ʌ ʒ ʔ)
    'U+02B0-02FF',   # Spacing Modifier Letters (ʰ ʲ ˠ ː ˥ ˦ ˧ ˨ ˩)
    'U+0300-036F',   # Combining Diacritical Marks (̃ ̄ ́ ̀ ̈ ̌ ̚ ̩ ͡)
    'U+1D00-1D7F',   # Phonetic Extensions (ᵻ ᴥ ᵊ)
    'U+1DC0-1DFF',   # Combining Diacritical Marks Supplement
    'U+1E00-1EFF',   # Latin Extended Additional (Vietnamese)
    'U+A700-A71F',   # Modifier Tone Letters (ꜜ ꜛ)
    'U+2000-206F',   # general punctuation (en/em dash, ellipsis, quotes)
])

TARGETS = [
    ('apps/web/src/app/fonts/LPPhonetic-Regular.woff2', 'woff2', True),
    ('apps/mobile/assets/fonts/LPPhonetic-Regular.ttf', '', False),  # raw sfnt (expo-font)
    ('apps/chrome-extension/fonts/LPPhonetic-Regular.woff2', 'woff2', True),
]


def _rename(font: TTFont) -> None:
    """Apply the OFL §3 rename and retain the notices (name table IDs)."""
    name = font['name']
    original_copyright = name.getDebugName(0) or 'Copyright (c) 2004-2022 SIL International'
    license_text = name.getDebugName(13) or ''
    license_url = name.getDebugName(14) or 'https://scripts.sil.org/OFL'

    records = {
        1: FAMILY,                                  # family
        2: STYLE,                                   # subfamily
        3: f'{FAMILY} {STYLE} 1.0',                 # unique id
        4: f'{FAMILY} {STYLE}',                     # full name
        6: 'LPPhonetic-Regular',                    # postscript name
        13: license_text,                           # license description (retained)
        14: license_url,                            # license URL (retained)
        16: FAMILY,                                 # typographic family
        17: STYLE,                                  # typographic subfamily
    }
    name.setName(original_copyright, 0, 3, 1, 0x409)
    for name_id, value in records.items():
        if value:
            name.setName(value, name_id, 3, 1, 0x409)
            name.setName(value, name_id, 1, 0, 0)


def _subset(source: str, flavor: str, drop_hinting: bool) -> bytes:
    args = [
        source,
        f'--unicodes={UNICODES}',
        '--layout-features=*',   # keep GPOS mark/mkmk/ccmp: the whole point
        '--name-IDs=*',
        '--notdef-outline',
        '--recommended-glyphs',
    ]
    if flavor:
        args.append(f'--flavor={flavor}')
    if drop_hinting:
        args.append('--no-hinting')
    # fontTools writes to a path, so subset via a temp file and read it back.
    with tempfile.NamedTemporaryFile(suffix=f'.{flavor or "ttf"}', delete=False) as tmp:
        tmp_path = tmp.name
    try:
        subset.main(args + [f'--output-file={tmp_path}'])
        font = TTFont(tmp_path)
        _rename(font)
        font['head'].created = _FIXED_TIME
        font['head'].modified = _FIXED_TIME
        font.recalcTimestamp = False
        font.save(tmp_path)
        with open(tmp_path, 'rb') as fh:
            return fh.read()
    finally:
        os.unlink(tmp_path)


# ── --verify: prove the emitted asset can actually set the acceptance matrix ──
# SPEC-131 R6. A glyph being present is not enough (a CJK face "has" U+0303 as a
# spacing glyph); the pair must have a MarkToBase anchor.
REQUIRED_GLYPHS = {
    0x254: 'ɔ', 0x153: 'œ', 0x251: 'ɑ', 0x25B: 'ɛ', 0x303: '̃',
    0x2E8: '˨', 0x2E9: '˩', 0x31A: '̚', 0x2E7: '˧', 0x361: '͡',
    0xA71C: 'ꜜ', 0x2C8: 'ˈ', 0x2D0: 'ː', 0x2B0: 'ʰ', 0x329: '̩',
}
REQUIRED_ANCHORS = {0x254: 'ɔ̃', 0x153: 'œ̃', 0x251: 'ɑ̃', 0x25B: 'ɛ̃', 0x6F: 'õ'}


def _verify(path: str) -> int:
    font = TTFont(path, lazy=False)
    cmap = font.getBestCmap() or {}
    family = font['name'].getDebugName(1)

    subs = []
    if 'GPOS' in font:
        for lookup in font['GPOS'].table.LookupList.Lookup:
            for sub in (lookup.SubTable or []):
                expanded = getattr(sub, 'ExtSubTable', None) or sub
                if expanded is not None and hasattr(expanded, 'MarkCoverage'):
                    subs.append(expanded)

    def anchor_for(base_cp: int, mark_cp: int = 0x303):
        base, mark = cmap.get(base_cp), cmap.get(mark_cp)
        if not base or not mark:
            return None
        for sub in subs:
            if mark in sub.MarkCoverage.glyphs and base in sub.BaseCoverage.glyphs:
                mi = sub.MarkCoverage.glyphs.index(mark)
                bi = sub.BaseCoverage.glyphs.index(base)
                klass = sub.MarkArray.MarkRecord[mi].Class
                anchors = sub.BaseArray.BaseRecord[bi].BaseAnchor
                if klass < len(anchors) and anchors[klass] is not None:
                    return (anchors[klass].XCoordinate, anchors[klass].YCoordinate)
        return None

    ok = True
    print(f'family: {family}')
    if family != FAMILY:
        print(f'  FAIL: family is "{family}", expected "{FAMILY}" (OFL §3 rename)')
        ok = False

    for cp, ch in REQUIRED_GLYPHS.items():
        if cp not in cmap:
            print(f'  FAIL: missing glyph {ch} (U+{cp:04X})')
            ok = False

    for cp, label in REQUIRED_ANCHORS.items():
        anchor = anchor_for(cp)
        if anchor is None:
            print(f'  FAIL: no MarkToBase anchor for {label}')
            ok = False
        else:
            print(f'  ok: {label} anchor at ({anchor[0]}, {anchor[1]})')

    print('verify:', 'PASS' if ok else 'FAIL')
    return 0 if ok else 1


def main() -> int:
    ap = argparse.ArgumentParser(description='Build the LP Phonetic IPA subset from Andika.')
    ap.add_argument('--source', default=os.path.expanduser('~/Library/Fonts/Andika-Regular.ttf'),
                    help='path to the upstream Andika-Regular.ttf')
    ap.add_argument('--check', action='store_true',
                    help='build into a temp dir and report whether the committed assets match')
    ap.add_argument('--verify', action='store_true',
                    help='check the committed web asset: rename, glyphs, mark anchors (SPEC-131 R6)')
    args = ap.parse_args()

    if args.verify:
        return _verify(os.path.join(REPO, TARGETS[0][0]))

    if not os.path.exists(args.source):
        print(f'error: source font not found: {args.source}', file=sys.stderr)
        print('       fetch Andika from https://software.sil.org/andika/download/', file=sys.stderr)
        return 2

    with open(args.source, 'rb') as fh:
        src_sha = hashlib.sha256(fh.read()).hexdigest()
    print(f'source: {args.source}')
    print(f'sha256: {src_sha}')

    root = tempfile.mkdtemp(prefix='lp-phonetic-') if args.check else REPO
    ok = True
    try:
        for rel, flavor, drop_hinting in TARGETS:
            data = _subset(args.source, flavor, drop_hinting)
            out = os.path.join(root, rel)
            os.makedirs(os.path.dirname(out), exist_ok=True)
            with open(out, 'wb') as fh:
                fh.write(data)
            digest = hashlib.sha256(data).hexdigest()[:16]
            if args.check:
                committed = os.path.join(REPO, rel)
                same = os.path.exists(committed) and open(committed, 'rb').read() == data
                ok = ok and same
                print(f'{"MATCHES" if same else "DIFFERS"}: {rel} ({len(data)/1024:.1f} KB, {digest})')
            else:
                print(f'wrote {rel} ({len(data)/1024:.1f} KB, sha256:{digest})')
        return 0 if ok else 1
    finally:
        if args.check:
            shutil.rmtree(root, ignore_errors=True)


if __name__ == '__main__':
    raise SystemExit(main())
