"""Read one transaction JSON object from stdin and score it with saved pipeline."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import joblib
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
MODEL_PATH = ROOT / "models" / "payment_failure_pipeline.joblib"


def main() -> None:
    row = json.load(sys.stdin)
    if row.get("status") not in {"Captured", "Failed"}:
        raise ValueError("Only terminal Captured/Failed rows can be scored.")
    timestamp = pd.to_datetime(row.get("txn_time"), errors="raise")
    sample = pd.DataFrame(
        [
            {
                "amount": float(row["amount"]),
                "hour": timestamp.hour,
                "day_of_week": timestamp.dayofweek,
                "user_age_group": row.get("user_age_group"),
                "state": row.get("state"),
                "device_os": row.get("device_os"),
                "upi_app": row.get("upi_app"),
                "payer_bank": row.get("payer_bank"),
                "txn_type": row.get("txn_type"),
                "merchant_category": row.get("merchant_category"),
            }
        ]
    )
    model = joblib.load(MODEL_PATH)
    probability = float(model.predict_proba(sample)[0, 1])
    print(json.dumps({"failure_score": probability, "model": "Gradient Boosting", "artifact": str(MODEL_PATH)}))


if __name__ == "__main__":
    main()
