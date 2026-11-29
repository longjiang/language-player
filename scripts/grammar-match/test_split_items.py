"""Tests for the HSK 2025 item splitter (SPEC-117, item 1).

Run with:
    python3.10 scripts/grammar-match/test_split_items.py

Each case is a rule from the spec or a shape that actually occurs in the 593
source rows.
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from split_items import (  # noqa: E402
    EXEMPT,
    make_id,
    policy_for,
    split_items,
    split_qualifier,
)


class TestSplitting(unittest.TestCase):
    def test_plain_enumeration(self):
        # The example from the request: id 152.
        got = split_items("需要、该、应该、愿意、得")
        self.assertEqual([i for i, _ in got], ["需要", "该", "应该", "愿意", "得"])

    def test_qualifier_is_separated(self):
        qualifier, body = split_qualifier("专用名量词：本、个、家")
        self.assertEqual(qualifier, "专用名量词")
        self.assertEqual(body, "本、个、家")
        self.assertEqual([i for i, _ in split_items("专用名量词：本、个、家")],
                         ["本", "个", "家"])

    def test_no_qualifier(self):
        self.assertEqual(split_qualifier("会、能"), ("", "会、能"))

    def test_sense_digits_are_stripped(self):
        got = split_items("才4、就5、并1")
        self.assertEqual(got, [("才", 4), ("就", 5), ("并", 1)])

    def test_sense_digit_with_stray_space(self):
        # id 26 really contains "了2 、吗".
        got = split_items("吧1、了2 、吗")
        self.assertEqual(got, [("吧", 1), ("了", 2), ("吗", None)])

    def test_trailing_separator_produces_no_empty_item(self):
        self.assertEqual(split_items("甲、乙、"), [("甲", None), ("乙", None)])

    def test_internal_spaces_are_trimmed(self):
        self.assertEqual(split_items("甲 、 乙"), [("甲", None), ("乙", None)])

    def test_parenthetical_is_preserved(self):
        # The bracket is part of the item; only the sense digit is stripped.
        self.assertEqual(split_items("有（一）点儿、非常"),
                         [("有（一）点儿", None), ("非常", None)])

    def test_slash_inside_an_item_is_preserved(self):
        # id 11: 一、二/两、三 — the slash is not an item separator.
        self.assertEqual(split_items("一、二/两、三"),
                         [("一", None), ("二/两", None), ("三", None)])

    def test_affix_dashes_are_preserved(self):
        self.assertEqual(split_items("—们、—边"), [("—们", None), ("—边", None)])
        self.assertEqual(split_items("小—、第—"), [("小—", None), ("第—", None)])

    def test_ocr_defect_is_corrected_before_splitting(self):
        # The correction runs on the whole cell, so 句 and 公斤 separate.
        cell = "专用名量词：把、句、公斤、斤"
        self.assertEqual([i for i, _ in split_items(cell)], ["把", "句", "公斤", "斤"])


class TestPolicy(unittest.TestCase):
    def test_cell_without_separator_is_single(self):
        self.assertEqual(policy_for("55", "处所+有+数量短语+名词"), "single")

    def test_enumeration_is_split(self):
        self.assertEqual(policy_for("152", "需要、该、应该、愿意、得"), "split")

    def test_exempt_cell_is_marked(self):
        self.assertEqual(policy_for("35", "名词、代词或名词性短语作主语"), "exempt")

    def test_exempt_list_covers_the_fourteen_cells(self):
        self.assertEqual(len(EXEMPT), 14)
        for pid in ("35", "135", "338", "339", "388", "392"):
            self.assertIn(pid, EXEMPT)


class TestIds(unittest.TestCase):
    def test_split_ids_are_two_digit_padded(self):
        self.assertEqual(make_id("152", 1, 5), "152.01")
        self.assertEqual(make_id("152", 9, 12), "152.09")
        self.assertEqual(make_id("152", 10, 12), "152.10")
        self.assertEqual(make_id("152", 36, 36), "152.36")

    def test_unsplit_row_keeps_the_plain_id(self):
        self.assertEqual(make_id("55", 1, 1), "55")

    def test_padding_sorts_correctly_as_text(self):
        ids = [make_id("152", i, 12) for i in range(1, 13)]
        self.assertEqual(ids, sorted(ids))


if __name__ == "__main__":
    unittest.main(verbosity=2)
