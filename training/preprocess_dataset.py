"""Validate and clean the locally downloaded SikhoNow UPI transactions CSV.

The original source file is read-only from this script's perspective. Cleaned
data and the Markdown quality report are written under ``data/`` in the project.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import pandas as pd


EXPECTED_COLUMNS = [
    "txn_id",
    "txn_time",
    "user_id",
    "user_age_group",
    "state",
    "device_os",
    "upi_app",
    "payer_bank",
    "txn_type",
    "merchant_category",
    "amount",
    "status",
    "failure_reason",
]
STATUS_MAP = {"SUCCESS": "Captured", "FAILED": "Failed", "PENDING": "Pending"}
SOURCE_URL = "https://sikhonow.in/projects/python-upi-transactions-eda"


def markdown_table(frame: pd.DataFrame) -> str:
    """Render a small dataframe as a Markdown table without extra packages."""
    if frame.empty:
        return "_(none)_"
    headers = [str(column) for column in frame.columns]
    rows = [[str(value) for value in row] for row in frame.itertuples(index=False, name=None)]
    lines = ["| " + " | ".join(headers) + " |", "| " + " | ".join("---" for _ in headers) + " |"]
    lines.extend("| " + " | ".join(row) + " |" for row in rows)
    return "\n".join(lines)


def clean_dataset(source: Path, output: Path, report: Path) -> dict[str, object]:
    raw = pd.read_csv(source, dtype={"txn_id": "string", "user_id": "string"})
    missing_columns = [column for column in EXPECTED_COLUMNS if column not in raw.columns]
    extra_columns = [column for column in raw.columns if column not in EXPECTED_COLUMNS]
    if missing_columns:
        raise ValueError(f"Required source columns are missing: {missing_columns}")

    # Normalize blank/whitespace-only strings to null, without filling any values.
    for column in raw.select_dtypes(include=["object", "string"]).columns:
        raw[column] = raw[column].map(lambda value: value.strip() if isinstance(value, str) else value)
        raw[column] = raw[column].replace("", pd.NA)

    before_rows = len(raw)
    missing_before = raw[EXPECTED_COLUMNS].isna().sum()
    parsed_time = pd.to_datetime(raw["txn_time"], errors="coerce")
    parsed_amount = pd.to_numeric(raw["amount"], errors="coerce")
    bad_id = raw["txn_id"].isna() | raw["txn_id"].eq("")
    bad_time = parsed_time.isna()
    bad_amount = parsed_amount.isna() | parsed_amount.le(0)
    normalized_status = raw["status"].str.strip().str.upper().map(STATUS_MAP)
    bad_status = normalized_status.isna()
    invalid = bad_id | bad_time | bad_amount | bad_status
    if invalid.any():
        examples = raw.loc[invalid, ["txn_id", "txn_time", "amount", "status"]].head(10).to_dict("records")
        raise ValueError(f"Found {int(invalid.sum())} rows with invalid ID/time/positive amount/status. Examples: {examples}")

    raw["txn_time"] = parsed_time
    raw["amount"] = parsed_amount.astype("int64" if (parsed_amount % 1 == 0).all() else "float64")
    raw["status"] = normalized_status

    # A transaction ID is the dataset identity. Exact duplicate rows are safe to
    # collapse; a repeated ID with different payloads is ambiguous and must stop.
    duplicate_id_mask = raw.duplicated("txn_id", keep=False)
    conflicting_ids: list[str] = []
    if duplicate_id_mask.any():
        distinct_payloads = raw.loc[duplicate_id_mask].groupby("txn_id", dropna=False)[EXPECTED_COLUMNS].nunique(dropna=False)
        conflicting_ids = distinct_payloads.index[distinct_payloads.gt(1).any(axis=1)].astype(str).tolist()
    if conflicting_ids:
        raise ValueError("Conflicting rows share transaction IDs; refusing to choose one: " + ", ".join(conflicting_ids[:20]))

    exact_duplicate_rows = int(raw.duplicated(keep="first").sum())
    cleaned = raw.drop_duplicates(keep="first").copy()
    if cleaned["txn_id"].duplicated().any():
        raise ValueError("Duplicate transaction IDs remain after exact duplicate removal.")

    # Preserve source reasons verbatim except outer whitespace. Do not synthesize
    # attempt counts, normalized failure codes, or recovery outcomes.
    cleaned["failure_reason"] = cleaned["failure_reason"].astype("string")
    output.parent.mkdir(parents=True, exist_ok=True)
    report.parent.mkdir(parents=True, exist_ok=True)
    cleaned.to_csv(output, index=False, date_format="%Y-%m-%dT%H:%M:%S")

    status_counts = cleaned["status"].value_counts(dropna=False).rename_axis("status").reset_index(name="rows")
    reason_counts = (
        cleaned.loc[cleaned["status"].eq("Failed"), "failure_reason"]
        .fillna("(missing; not imputed)")
        .value_counts(dropna=False)
        .rename_axis("source failure_reason").reset_index(name="failed rows")
    )
    missing_after = cleaned[EXPECTED_COLUMNS].isna().sum()
    missing_table = pd.DataFrame({"column": missing_after.index, "missing rows": missing_after.values})
    missing_table = missing_table[missing_table["missing rows"].gt(0)]
    amount_summary = cleaned["amount"].describe(percentiles=[0.25, 0.5, 0.75])
    time_min = cleaned["txn_time"].min()
    time_max = cleaned["txn_time"].max()

    summary: dict[str, object] = {
        "source": str(source),
        "raw_rows": before_rows,
        "clean_rows": len(cleaned),
        "exact_duplicate_rows_removed": exact_duplicate_rows,
        "unique_transaction_ids": int(cleaned["txn_id"].nunique()),
        "source_columns": list(raw.columns),
        "extra_source_columns": extra_columns,
        "missing_before": {key: int(value) for key, value in missing_before.items() if value},
        "missing_after": {key: int(value) for key, value in missing_after.items() if value},
        "status_counts": {key: int(value) for key, value in cleaned["status"].value_counts().items()},
        "failure_reason_counts": {str(key): int(value) for key, value in reason_counts.set_index("source failure_reason")["failed rows"].items()},
        "date_min": time_min.isoformat(),
        "date_max": time_max.isoformat(),
        "amount_summary": {key: float(value) for key, value in amount_summary.items()},
        "output": str(output),
        "report": str(report),
    }

    lines = [
        "# SikhoNow UPI Transactions — Data Quality and EDA",
        "",
        f"Source file: `{source}`",
        f"Clean output: `{output}`",
        f"Rows: {before_rows:,} raw → {len(cleaned):,} cleaned; removed {exact_duplicate_rows:,} exact duplicate rows.",
        f"Transaction IDs: {cleaned['txn_id'].nunique():,} unique; duplicate IDs with conflicting payloads: 0 (the script would stop if found).",
        f"Timestamp coverage: {time_min} to {time_max} (source timestamps contain no timezone; timezone was not inferred).",
        "",
        "## Status distribution",
        "",
        markdown_table(status_counts),
        "",
        "## Failure reasons observed on failed transactions",
        "",
        markdown_table(reason_counts),
        "",
        "## Missing values after cleaning",
        "",
        markdown_table(missing_table),
        "",
        "Missing values were retained as nulls. No payment attempt counts, normalized failure codes, or recovery outcomes were created.",
        "",
        "## Amount summary (source units; dataset is UPI/INR context)",
        "",
        markdown_table(pd.DataFrame([{"statistic": key, "amount": f"{value:,.2f}"} for key, value in amount_summary.items()])),
        "",
        "## Data handling and limitations",
        "",
        "- Status values were mapped from source `SUCCESS`, `FAILED`, `PENDING` to `Captured`, `Failed`, `Pending`; the source meaning is otherwise unchanged.",
        "- Duplicate transaction IDs were checked for conflicting payloads before exact duplicate rows were removed. Conflicts cause a hard failure.",
        "- Source `failure_reason` values were preserved; blanks were not imputed. Merchant category blanks were also retained.",
        "- Timestamp parsing is timezone-naive because the source has no timezone offset. Amounts are numeric and must be positive; the source has no currency column.",
        "- This is synthetic historical data, not live payment activity. No statistical or predictive claim is made by this cleaning report.",
        "",
        "## Attribution and license",
        "",
        f"Dataset: SikhoNow, [Python UPI Transactions EDA]({SOURCE_URL}). The dataset was supplied as synthetic and licensed under CC BY 4.0. Attribute SikhoNow and retain the source link when redistributing derived data; consult the source page for its exact attribution details.",
        "",
    ]
    report.write_text("\n".join(lines), encoding="utf-8")
    return summary


def main() -> None:
    project_dir = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=project_dir.parent / "upi-transactions.csv")
    parser.add_argument("--output", type=Path, default=project_dir / "data" / "upi_transactions_clean.csv")
    parser.add_argument("--report", type=Path, default=project_dir / "data" / "data_quality_report.md")
    args = parser.parse_args()
    summary = clean_dataset(args.input, args.output, args.report)
    print(pd.Series(summary, dtype="object").to_json(indent=2, force_ascii=False))


if __name__ == "__main__":
    main()
