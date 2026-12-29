from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "training"))
from train_failure_model import DATA_PATH, prepare_data  # noqa: E402


class TrainingPipelineTests(unittest.TestCase):
    def test_chronological_split_and_pre_outcome_features(self) -> None:
        train_x, test_x, train_y, test_y, info = prepare_data(DATA_PATH)
        self.assertEqual(info["terminal_rows"], 2987)
        self.assertEqual(info["pending_excluded"], 13)
        self.assertEqual(info["failure_rows"], 86)
        self.assertEqual(info["test_failures"], 20)
        self.assertLessEqual(info["train_end"], info["test_start"])
        self.assertEqual(set(train_x.columns), set(test_x.columns))
        self.assertNotIn("status", train_x.columns)
        self.assertNotIn("failure_reason", train_x.columns)
        self.assertNotIn("user_id", train_x.columns)
        self.assertEqual(int(train_y.sum()), 66)
        self.assertEqual(int(test_y.sum()), 20)


if __name__ == "__main__":
    unittest.main()
