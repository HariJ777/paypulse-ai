"""Train and compare failure classifiers on the cleaned historical dataset.

The target uses only terminal Captured/Failed rows. Pending rows are excluded,
and status, failure_reason, IDs, and user IDs are never model input features.
"""

from __future__ import annotations

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    average_precision_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.utils.class_weight import compute_sample_weight


ROOT = Path(__file__).resolve().parents[1]
DATA_PATH = ROOT / "data" / "upi_transactions_clean.csv"
MODEL_DIR = ROOT / "models"
REPORT_PATH = ROOT / "data" / "model_evaluation_report.md"
MODEL_PATH = MODEL_DIR / "payment_failure_pipeline.joblib"
RANDOM_STATE = 20261228
NUMERIC = ["amount", "hour", "day_of_week"]
CATEGORICAL = [
    "user_age_group",
    "state",
    "device_os",
    "upi_app",
    "payer_bank",
    "txn_type",
    "merchant_category",
]


def make_preprocessor() -> ColumnTransformer:
    numeric = Pipeline([("impute", SimpleImputer(strategy="median")), ("scale", StandardScaler())])
    categorical = Pipeline(
        [
            ("impute", SimpleImputer(strategy="constant", fill_value="Unknown")),
            ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
        ]
    )
    return ColumnTransformer([("numeric", numeric, NUMERIC), ("categorical", categorical, CATEGORICAL)])


def build_models() -> dict[str, Pipeline]:
    return {
        "Logistic Regression": Pipeline(
            [
                ("preprocess", make_preprocessor()),
                ("model", LogisticRegression(class_weight="balanced", max_iter=2000, random_state=RANDOM_STATE)),
            ]
        ),
        "Random Forest": Pipeline(
            [
                ("preprocess", make_preprocessor()),
                (
                    "model",
                    RandomForestClassifier(
                        n_estimators=400,
                        min_samples_leaf=3,
                        class_weight="balanced_subsample",
                        random_state=RANDOM_STATE,
                        n_jobs=-1,
                    ),
                ),
            ]
        ),
        "Gradient Boosting": Pipeline(
            [
                ("preprocess", make_preprocessor()),
                ("model", GradientBoostingClassifier(random_state=RANDOM_STATE, n_estimators=120, learning_rate=0.04, max_depth=2)),
            ]
        ),
    }


def prepare_data(path: Path) -> tuple[pd.DataFrame, pd.DataFrame, pd.Series, pd.Series, dict[str, object]]:
    data = pd.read_csv(path)
    if "status" not in data or "txn_time" not in data:
        raise ValueError("Cleaned data is missing required status or txn_time fields.")
    timestamps = pd.to_datetime(data["txn_time"], errors="coerce")
    if timestamps.isna().any():
        raise ValueError("Cleaned data contains unparseable timestamps.")
    data["hour"] = timestamps.dt.hour
    data["day_of_week"] = timestamps.dt.dayofweek

    terminal = data.loc[data["status"].isin(["Captured", "Failed"])].copy()
    terminal_times = timestamps.loc[terminal.index]
    # Feature availability is limited to fields known at payment initiation.
    # Status and failure_reason are targets/after-outcome evidence, never inputs.
    features = terminal[NUMERIC + CATEGORICAL].copy()
    target = terminal["status"].eq("Failed").astype(int)
    ordered = pd.DataFrame({"time": terminal_times, "position": np.arange(len(terminal))}).sort_values(
        ["time", "position"], kind="stable"
    )
    split_at = int(len(ordered) * 0.8)
    train_indices = ordered.iloc[:split_at]["position"].to_numpy()
    test_indices = ordered.iloc[split_at:]["position"].to_numpy()
    train_x, test_x = features.iloc[train_indices], features.iloc[test_indices]
    train_y, test_y = target.iloc[train_indices], target.iloc[test_indices]
    if train_y.nunique() < 2 or test_y.nunique() < 2:
        raise ValueError(
            "Chronological 80/20 split does not contain both classes in train and test. "
            "Do not silently switch to random evaluation; review the small/ordered failure sample."
        )
    info = {
        "cleaned_rows": int(len(data)),
        "terminal_rows": int(len(terminal)),
        "pending_excluded": int(data["status"].eq("Pending").sum()),
        "failure_rows": int(target.sum()),
        "captured_rows": int((target == 0).sum()),
        "train_rows": int(len(train_y)),
        "test_rows": int(len(test_y)),
        "train_failures": int(train_y.sum()),
        "train_captured": int((train_y == 0).sum()),
        "test_failures": int(test_y.sum()),
        "test_captured": int((test_y == 0).sum()),
        "test_failure_prevalence_baseline_pr_auc": float(test_y.mean()),
        "train_end": str(terminal_times.iloc[train_indices].max()),
        "test_start": str(terminal_times.iloc[test_indices].min()),
        "features": NUMERIC + CATEGORICAL,
        "excluded_features": ["txn_id", "user_id", "status (target)", "failure_reason (post-outcome)"],
    }
    return train_x, test_x, train_y, test_y, info


def evaluate() -> dict[str, object]:
    train_x, test_x, train_y, test_y, info = prepare_data(DATA_PATH)
    results: dict[str, object] = {}
    fitted: dict[str, Pipeline] = {}
    for name, pipeline in build_models().items():
        fit_kwargs = {}
        if name == "Gradient Boosting":
            fit_kwargs["model__sample_weight"] = compute_sample_weight(class_weight="balanced", y=train_y)
        pipeline.fit(train_x, train_y, **fit_kwargs)
        probabilities = pipeline.predict_proba(test_x)[:, 1]
        predictions = (probabilities >= 0.5).astype(int)
        results[name] = {
            "threshold": 0.5,
            "precision": float(precision_score(test_y, predictions, zero_division=0)),
            "recall": float(recall_score(test_y, predictions, zero_division=0)),
            "f1": float(f1_score(test_y, predictions, zero_division=0)),
            "roc_auc": float(roc_auc_score(test_y, probabilities)),
            "pr_auc_average_precision": float(average_precision_score(test_y, probabilities)),
            "confusion_matrix_labels_actual_predicted": confusion_matrix(test_y, predictions, labels=[0, 1]).tolist(),
            "predicted_failures": int(predictions.sum()),
        }
        fitted[name] = pipeline

    selected_name = max(results, key=lambda name: (results[name]["pr_auc_average_precision"], results[name]["recall"], results[name]["precision"]))
    info["models"] = results
    info["selection"] = {
        "selected_model": selected_name,
        "criterion": "Highest chronological holdout average precision (PR-AUC); tie-break by recall then precision.",
        "artifact": str(MODEL_PATH),
    }
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(fitted[selected_name], MODEL_PATH)
    (MODEL_DIR / "evaluation.json").write_text(json.dumps(info, indent=2), encoding="utf-8")
    write_report(info)
    return info


def write_report(info: dict[str, object]) -> None:
    rows = []
    for name, metric in info["models"].items():
        cm = metric["confusion_matrix_labels_actual_predicted"]
        rows.append(
            {
                "Model": name,
                "Precision": f"{metric['precision']:.3f}",
                "Recall": f"{metric['recall']:.3f}",
                "F1": f"{metric['f1']:.3f}",
                "ROC-AUC": f"{metric['roc_auc']:.3f}",
                "PR-AUC (AP)": f"{metric['pr_auc_average_precision']:.3f}",
                "Confusion [[TN,FP],[FN,TP]]": str(cm),
            }
        )
    frame = pd.DataFrame(rows)
    headings = list(frame.columns)
    results_table = "| " + " | ".join(headings) + " |\n| " + " | ".join("---" for _ in headings) + " |\n"
    results_table += "\n".join("| " + " | ".join(str(value) for value in row) + " |" for row in frame.itertuples(index=False, name=None))
    (MODEL_DIR / "evaluation.json").write_text(json.dumps(info, indent=2), encoding="utf-8")
    lines = [
        "# Payment Failure Model Evaluation",
        "",
        "## Dataset and target",
        "",
        f"- Cleaned rows: {info['cleaned_rows']:,}; terminal captured/failed rows used: {info['terminal_rows']:,}; pending rows excluded: {info['pending_excluded']:,}.",
        f"- Failure examples: {info['failure_rows']:,}; captured examples: {info['captured_rows']:,}.",
        f"- Chronological split: train {info['train_rows']:,} rows (failures {info['train_failures']:,}) through {info['train_end']}; test {info['test_rows']:,} rows (failures {info['test_failures']:,}) from {info['test_start']}.",
        f"- Test-set failure prevalence baseline for average precision: {info['test_failure_prevalence_baseline_pr_auc']:.3f}.",
        "- Prediction target: `Failed` vs `Captured`. Pending is not treated as a confirmed negative.",
        "- Pre-outcome inputs: `" + "`, `".join(info["features"]) + "`.",
        "- Explicitly excluded: status from inputs, failure_reason, txn_id, user_id. No recovery outcome target exists.",
        "",
        "## Model comparison",
        "",
        results_table,
        "",
        f"Selected by chronological holdout average precision (PR-AUC), then recall and precision: **{info['selection']['selected_model']}**.",
        "The displayed threshold is fixed at 0.5; it was not tuned against the holdout.",
        "",
        "## Interpretation limits",
        "",
        "- Synthetic historical dataset; results do not demonstrate performance on live Razorpay traffic or real customers.",
        "- Only 86 failed examples exist in the cleaned terminal dataset; chronological holdout support is smaller still, so estimates are unstable and subgroup metrics are not production evidence.",
        "- The source does not document whether each demographic/device/app/bank field is known before transaction outcome in a real system. Their use here assumes they are captured at initiation and requires production validation.",
        "- Captured/Failed labels represent the source snapshot; pending transactions were excluded because their final outcomes are unknown.",
        "- This predicts a dataset failure label only. It does not predict recoverability, retry outcomes, outage causality, or revenue loss.",
        "- All scores are offline evaluation evidence, not calibrated probabilities or operational decision thresholds.",
        "",
    ]
    REPORT_PATH.write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    print(json.dumps(evaluate(), indent=2))
