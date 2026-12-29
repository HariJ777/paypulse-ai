# SikhoNow UPI Transactions — Data Quality and EDA

Source file: `C:\Users\harin\Downloads\PayPulse-MVP\upi-transactions.csv`
Clean output: `C:\Users\harin\Downloads\PayPulse-MVP\PayPulse-Gemini\data\upi_transactions_clean.csv`
Rows: 3,024 raw → 3,000 cleaned; removed 24 exact duplicate rows.
Transaction IDs: 3,000 unique; duplicate IDs with conflicting payloads: 0 (the script would stop if found).
Timestamp coverage: 2026-01-01 00:12:11 to 2026-03-31 23:35:29 (source timestamps contain no timezone; timezone was not inferred).

## Status distribution

| status | rows |
| --- | --- |
| Captured | 2901 |
| Failed | 86 |
| Pending | 13 |

## Failure reasons observed on failed transactions

| source failure_reason | failed rows |
| --- | --- |
| Insufficient balance | 28 |
| Incorrect UPI PIN | 20 |
| Bank server unavailable | 18 |
| Timeout | 16 |
| Limit exceeded | 4 |

## Missing values after cleaning

| column | missing rows |
| --- | --- |
| merchant_category | 1103 |
| failure_reason | 2914 |

Missing values were retained as nulls. No payment attempt counts, normalized failure codes, or recovery outcomes were created.

## Amount summary (source units; dataset is UPI/INR context)

| statistic | amount |
| --- | --- |
| count | 3,000.00 |
| mean | 1,339.32 |
| std | 4,588.20 |
| min | 2.00 |
| 25% | 162.00 |
| 50% | 338.50 |
| 75% | 800.00 |
| max | 113,700.00 |

## Data handling and limitations

- Status values were mapped from source `SUCCESS`, `FAILED`, `PENDING` to `Captured`, `Failed`, `Pending`; the source meaning is otherwise unchanged.
- Duplicate transaction IDs were checked for conflicting payloads before exact duplicate rows were removed. Conflicts cause a hard failure.
- Source `failure_reason` values were preserved; blanks were not imputed. Merchant category blanks were also retained.
- Timestamp parsing is timezone-naive because the source has no timezone offset. Amounts are numeric and must be positive; the source has no currency column.
- This is synthetic historical data, not live payment activity. No statistical or predictive claim is made by this cleaning report.

## Attribution and license

Dataset: SikhoNow, [Python UPI Transactions EDA](https://sikhonow.in/projects/python-upi-transactions-eda). The dataset was supplied as synthetic and licensed under CC BY 4.0. Attribute SikhoNow and retain the source link when redistributing derived data; consult the source page for its exact attribution details.
