# Payment Failure Model Evaluation

## Dataset and target

- Cleaned rows: 3,000; terminal captured/failed rows used: 2,987; pending rows excluded: 13.
- Failure examples: 86; captured examples: 2,901.
- Chronological split: train 2,389 rows (failures 66) through 2026-03-14 07:01:27; test 598 rows (failures 20) from 2026-03-14 09:36:53.
- Test-set failure prevalence baseline for average precision: 0.033.
- Prediction target: `Failed` vs `Captured`. Pending is not treated as a confirmed negative.
- Pre-outcome inputs: `amount`, `hour`, `day_of_week`, `user_age_group`, `state`, `device_os`, `upi_app`, `payer_bank`, `txn_type`, `merchant_category`.
- Explicitly excluded: status from inputs, failure_reason, txn_id, user_id. No recovery outcome target exists.

## Model comparison

| Model | Precision | Recall | F1 | ROC-AUC | PR-AUC (AP) | Confusion [[TN,FP],[FN,TP]] |
| --- | --- | --- | --- | --- | --- | --- |
| Logistic Regression | 0.042 | 0.450 | 0.077 | 0.579 | 0.049 | [[373, 205], [11, 9]] |
| Random Forest | 0.000 | 0.000 | 0.000 | 0.511 | 0.055 | [[578, 0], [20, 0]] |
| Gradient Boosting | 0.024 | 0.200 | 0.042 | 0.448 | 0.072 | [[413, 165], [16, 4]] |

Selected by chronological holdout average precision (PR-AUC), then recall and precision: **Gradient Boosting**.
The displayed threshold is fixed at 0.5; it was not tuned against the holdout.

## Interpretation limits

- Synthetic historical dataset; results do not demonstrate performance on live Razorpay traffic or real customers.
- Only 86 failed examples exist in the cleaned terminal dataset; chronological holdout support is smaller still, so estimates are unstable and subgroup metrics are not production evidence.
- The source does not document whether each demographic/device/app/bank field is known before transaction outcome in a real system. Their use here assumes they are captured at initiation and requires production validation.
- Captured/Failed labels represent the source snapshot; pending transactions were excluded because their final outcomes are unknown.
- This predicts a dataset failure label only. It does not predict recoverability, retry outcomes, outage causality, or revenue loss.
- All scores are offline evaluation evidence, not calibrated probabilities or operational decision thresholds.
