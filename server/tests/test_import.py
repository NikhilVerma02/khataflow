"""Tests for Phase 7 PDF statement parser helper and endpoint."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

SERVER_ROOT = Path(__file__).resolve().parents[1]
if str(SERVER_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVER_ROOT))

from app.import_routes import parse_pdf_lines  # noqa: E402


class TestStatementImportParser(unittest.TestCase):
    def test_extracts_debit_and_credit_lines_from_statement_text(self) -> None:
        sample_text = (
            "Statement Summary Page 1\n"
            "14/12/2026 ZEPTO MARKETPLACE MUMBAI 1,240.50 Dr\n"
            "15/12/2026 SWIGGY REFUND BANGALORE 200.00 Cr\n"
            "2026-12-20 NETFLIX ENTERTAINMENT 649.00\n"
        )
        rows = parse_pdf_lines(sample_text)
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows[0]["date"], "2026-12-14")
        self.assertEqual(rows[0]["amountPaise"], 124050)
        self.assertEqual(rows[0]["type"], "expense")
        self.assertEqual(rows[1]["date"], "2026-12-15")
        self.assertEqual(rows[1]["amountPaise"], 20000)
        self.assertEqual(rows[1]["type"], "refund")
        self.assertEqual(rows[2]["date"], "2026-12-20")
        self.assertEqual(rows[2]["amountPaise"], 64900)


if __name__ == "__main__":
    unittest.main()
