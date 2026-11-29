"""Tests for the HSK grammar normaliser (SPEC-116, item 1).

Run with:
    python3.10 scripts/grammar-match/test_normalize.py
    python3.10 -m unittest discover -s scripts/grammar-match -p 'test_*.py'

Every case below is either a rule from the spec or a bug that actually
occurred on 2026-11-29.
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import PLACEHOLDER, level_num  # noqa: E402
from normalize import cjk_only, normalize, row_variants, variants  # noqa: E402

P = PLACEHOLDER


class TestPlaceholders(unittest.TestCase):
    def test_ellipsis_and_asterisk_agree(self):
        # The single most important equivalence: 2025 `……` vs 2010 `*`.
        self.assertEqual(normalize("即使……，也……"), normalize("即使*也*"))

    def test_single_ellipsis_form(self):
        self.assertEqual(normalize("即使…也"), normalize("即使……也"))

    def test_ascii_ellipsis_form(self):
        self.assertEqual(normalize("即使...也"), normalize("即使……也"))

    def test_latin_constituents_become_placeholders(self):
        self.assertEqual(normalize("V 得正好"), f"{P}得正好")
        self.assertEqual(normalize("N & N 差不多"), f"{P}{P}差不多")

    def test_latin_with_digit_is_one_placeholder(self):
        # The bug this guards: stripping digits first would leave a bare `V`.
        self.assertEqual(normalize("V1 而 V2"), f"{P}而{P}")
        self.assertEqual(normalize("S1 也 S2"), f"{P}也{P}")

    def test_hash_is_a_placeholder(self):
        # The 2010 bank writes numerals as `#` (`上 #`, `# 倍`). Dropping it
        # instead of mapping it made `上 #` look like the bare word `上`.
        self.assertEqual(normalize("上 #"), f"上{P}")
        self.assertEqual(normalize("# 倍"), f"{P}倍")
        self.assertEqual(normalize("第 # M N"), f"第{P}{P}{P}")

    def test_repeated_placeholder_forms_collapse_to_one_slot(self):
        self.assertEqual(normalize("即使……*也"), f"即使{P}也")
        self.assertEqual(normalize("即使……，也"), f"即使{P}也")

    def test_adjacent_slots_stay_separate(self):
        # `N & N` is two slots; only runs *without* intervening text collapse.
        self.assertEqual(normalize("N & N 差不多"), f"{P}{P}差不多")


class TestDisambiguationDigits(unittest.TestCase):
    def test_trailing_digit_after_cjk_is_stripped(self):
        # 才4 / 就5 / 并1 / 由1 / 等2 select a homonym sense.
        self.assertEqual(normalize("才4"), "才")
        self.assertEqual(normalize("并由1"), "并由")
        self.assertEqual(normalize("等2"), "等")

    def test_digit_not_after_cjk_is_unaffected(self):
        # 量词 is Chinese, so this cell has no placeholders at all.
        self.assertEqual(normalize("一+量词+比+一+量词"), "一量词比一量词")


class TestPunctuation(unittest.TestCase):
    def test_punctuation_and_spaces_dropped(self):
        self.assertEqual(normalize("不是……，而是……"), f"不是{P}而是{P}")
        self.assertEqual(normalize("主语 + 把 + 宾语"), "主语把宾语")

    def test_parentheses_dropped_but_content_kept(self):
        self.assertEqual(normalize("（没）有什么（好）X的"), f"没有什么好{P}的")


class TestVariants(unittest.TestCase):
    def test_slash_alternatives_expand(self):
        got = variants("无论……，都/也……")
        self.assertIn(f"无论{P}都{P}", got)
        self.assertIn(f"无论{P}也{P}", got)

    def test_parenthetical_optional_form(self):
        got = variants("（由于）……，因此……")
        self.assertIn(f"由于{P}因此{P}", got)
        self.assertIn(f"{P}因此{P}", got)

    def test_variants_are_deduplicated(self):
        got = variants("敢")
        self.assertEqual(got, ["敢"])

    def test_row_variants_reads_pattern_before_structure(self):
        row = {"pattern": "无论*都|不管*都", "structure": "无论/不管 Q 都"}
        got = row_variants(row)
        self.assertIn(f"无论{P}都", got)
        self.assertIn(f"不管{P}都", got)

    def test_row_variants_survives_missing_columns(self):
        self.assertEqual(row_variants({"pattern": "", "structure": ""}), [])


class TestCjkOnly(unittest.TestCase):
    def test_strips_placeholders(self):
        self.assertEqual(cjk_only(normalize("即使……，也……")), "即使也")

    def test_keeps_all_content(self):
        self.assertEqual(cjk_only(normalize("X是X，Y是Y")), "是是")


class TestLevelNum(unittest.TestCase):
    def test_plain_levels(self):
        self.assertEqual(level_num("HSK1"), 1)
        self.assertEqual(level_num("HSK4"), 4)
        self.assertEqual(level_num("4"), 4)

    def test_top_band_does_not_raise(self):
        # Regression: int('HSK7-9') raises ValueError.
        self.assertEqual(level_num("HSK7-9"), 7)
        self.assertEqual(level_num("7-9"), 7)


class TestGoldPairs(unittest.TestCase):
    """Pairs confirmed by hand; these must normalise to the same skeleton."""

    def test_333_matches_4_01_4(self):
        self.assertEqual(
            normalize("即使……，也……"),
            normalize("即使*也*"),
        )

    def test_280_matches_4_16_8(self):
        self.assertEqual(
            normalize("拿……来说"),
            normalize("拿*来说"),
        )

    def test_313_matches_4_03_4(self):
        self.assertEqual(
            normalize("首先……，其次……"),
            normalize("首先*其次*"),
        )

    def test_negative_bare_bu_shi_is_not_the_pattern(self):
        # `不是……，而是……` must NOT normalise to bare `不是`; the scorer's
        # leading-char gate and length term are what keep them apart.
        self.assertNotEqual(
            normalize("不是……，而是……"),
            normalize("不是"),
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
