from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "training"))
from preprocess_dataset import EXPECTED_COLUMNS, clean_dataset  # noqa: E402


class PreprocessingTests(unittest.TestCase):
    def make_frame(self) -> pd.DataFrame:
        return pd.DataFrame(
            [
                ["T1", "2026-01-01 10:00:00", "U1", "25-34", "Delhi", "Android", "App A", "Bank A", "P2P", None, 100, "SUCCESS", None],
                ["T1", "2026-01-01 10:00:00", "U1", "25-34", "Delhi", "Android", "App A", "Bank A", "P2P", None, 100, "SUCCESS", None],
                ["T2", "2026-01-01 10:01:00", "U2", "35-44", "Delhi", "iOS", "App B", "Bank B", "P2M", "Food", 250, "FAILED", "Timeout"],
                ["T3", "2026-01-01 10:02:00", "U3", "18-24", "Delhi", "Android", "App C", "Bank C", "P2P", None, 50, "PENDING", None],
            ],
            columns=EXPECTED_COLUMNS,
        )

    def test_exact_duplicates_are_removed_and_missing_reasons_remain_missing(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source, output, report = root / "source.csv", root / "clean.csv", root / "report.md"
            self.make_frame().to_csv(source, index=False)
            original_bytes = source.read_bytes()
            result = clean_dataset(source, output, report)
            clean = pd.read_csv(output)
            self.assertEqual(result["raw_rows"], 4)
            self.assertEqual(result["clean_rows"], 3)
            self.assertEqual(result["exact_duplicate_rows_removed"], 1)
            self.assertEqual(clean.loc[clean["txn_id"] == "T2", "failure_reason"].iloc[0], "Timeout")
            self.assertTrue(pd.isna(clean.loc[clean["txn_id"] == "T1", "failure_reason"].iloc[0]))
            self.assertEqual(source.read_bytes(), original_bytes)
            self.assertIn("CC BY 4.0", report.read_text(encoding="utf-8"))

    def test_conflicting_duplicate_transaction_id_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "source.csv"
            frame = self.make_frame().drop(index=1).copy()
            duplicate = frame.iloc[0].copy()
            duplicate["amount"] = 999
            frame = pd.concat([frame, pd.DataFrame([duplicate])], ignore_index=True)
            frame.to_csv(source, index=False)
            with self.assertRaisesRegex(ValueError, "Conflicting rows"):
                clean_dataset(source, root / "clean.csv", root / "report.md")


if __name__ == "__main__":
    unittest.main()
