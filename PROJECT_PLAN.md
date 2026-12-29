# PayPulse Project Plan

## Phase status

- [x] Phase 1 — Project audit (complete; no application functionality changed)
- [x] Phase 2 — Dataset preprocessing (complete)
- [x] Phase 3 — Database integration (complete)
- [x] Phase 4 — Payment analytics (complete)
- [x] Phase 5 — Machine learning (complete; weak synthetic-data evaluation documented)
- [x] Phase 6 — Gemini and OpenAI agent integration (complete; one live Gemini request verified, OpenAI unverified)
- [x] Phase 7 — Razorpay test-mode integration (complete; implementation remains test-only)
- [x] Phase 8 — Frontend refinement (complete)
- [x] Phase 9 — Testing and security (complete; mock/local verification only)
- [x] Phase 10 — GitHub, deployment and Razorpay application preparation (complete; not published/deployed)

## Phase 1 — Audit findings

### Project structure observed

- `server.js`: Node.js HTTP server, local environment loading, static file serving, and investigation endpoint.
- `agent.js`: Gemini Interactions API function-calling loop and five read-only tools backed by the in-memory demo dataset.
- `engine.js`: deterministic validation, seeded synthetic demo data, diagnostic policies, model scoring, summary/incident helpers, and browser CSV parsing.
- `app.js`, `index.html`, `styles.css`: browser dashboard, CSV import, analytics, and AI investigation UI.
- `model.js`, `training/train_model.py`: generated logistic-regression coefficients and a standard-library training script using simulated labels.
- `tests/`: Node built-in test files for deterministic engine behavior and a mocked Gemini tool-call lifecycle.
- `package.json`: Node.js >=20; `start` and `test` scripts; no declared npm dependencies.
- `.env.example`, `.gitignore`, `README.md`.

### Downloaded dataset located and inspected

- File: `../upi-transactions.csv` (at the parent `PayPulse-MVP` folder; not inside `PayPulse-Gemini`).
- CSV data rows before duplicate removal: **3,024**. This is a raw row count, not a unique-transaction count.
- Columns, in file order: `txn_id`, `txn_time`, `user_id`, `user_age_group`, `state`, `device_os`, `upi_app`, `payer_bank`, `txn_type`, `merchant_category`, `amount`, `status`, `failure_reason`.
- A small sample confirms timestamps formatted like `2026-01-01 00:12:11`, numeric-looking amounts, statuses such as `SUCCESS`, and blank merchant category/failure reason values on successful examples. This audit did not clean or transform any records.
- The request describes this as synthetic and CC BY 4.0, sourced from SikhoNow. Preserve attribution to SikhoNow and the source URL in dataset documentation and the eventual README; verify any attribution wording/required link while implementing Phase 2.
- No dataset file was copied, downloaded, or modified in Phase 1.

### Current capabilities and gaps

- The existing demo is intentionally in-memory and synthetic. The AI agent only inspects seeded demo payments; browser-imported CSV data does not feed the backend agent.
- Existing rule-based diagnostics, read-only tool dispatch, API-call/tool-call bounds, local rate limiting, and visible tool activity provide a useful baseline. An actual Gemini request was not performed in this audit.
- The frontend CSV contract is a different schema (`id,method,amount,minutes,attempts,status,code`) and includes fields such as attempt count and normalized failure code that the downloaded dataset does not provide. Do not invent these fields; design an explicit source-aware mapping in Phase 2/3.
- Existing logistic regression is trained on generated simulated outcomes, not the downloaded dataset. The “recovery propensity” model is not an observed recovery model and should not be represented as one. Phase 5 must use only genuine available pre-outcome features and disclose dataset limits.
- Existing analytics describe fixed synthetic demo activity; dataset-backed historical metrics and source labels are not yet implemented.
- SQLite, transaction filtering/pagination, persistence/audit tables, bank/app/time analytics, comparative failure classifiers, OpenAI provider support, Razorpay test webhooks, and source separation are not present.
- README provides a Windows run path, but its text appears to have an extra duplicate `Copy-Item` / `notepad` snippet embedded after the first setup code fence. Reconcile during the documentation phase, not now.
- `.env.example` currently contains the safe placeholder `GEMINI_API_KEY=YOUR_KEY_HERE`; real credentials must remain in ignored `.env` and never be committed.
- The test suite exists, but tests were **not run** in Phase 1. No test or live-provider result is claimed.

## Required dependencies (planned, not installed)

- Existing application: Node.js 20+; no npm dependencies are currently declared. Existing tests use Node's built-in test runner.
- Phase 2: Python 3 and Pandas (plus standard-library CSV/JSON/report utilities as appropriate). Select and document a reproducible dependency declaration before installation.
- Phase 3: SQLite. Prefer Python's standard-library `sqlite3` or Node's built-in/selected SQLite approach after inspecting runtime compatibility; avoid adding a dependency without need.
- Phase 5: likely scikit-learn and a model serialization package supported by the chosen approach; decide versions and reproducibility after inspecting cleaned data and class counts. Phase 5 must not be started early.
- Phase 6: provider SDKs only if needed; current Gemini integration uses Node's built-in `fetch`. Select and pin any OpenAI dependency during that phase.
- Phase 7: Razorpay webhook verification can use Node crypto primitives; any SDK addition must be justified against official documentation.
- No dependencies were installed in Phase 1.

## Sequential roadmap

### Phase 2 — Dataset preprocessing

**Completed:** Added a reusable Pandas preprocessing script and ran it against the local source CSV. It validated required columns, parsed timestamps, required positive numeric amounts and recognized statuses, checked repeated IDs for payload conflicts, removed only exact duplicates, normalized status labels for the current app's vocabulary, retained the observed source failure reasons, and left missing optional values null. It did not generate attempt counts, failure codes, or recovery outcomes. The source CSV was not modified.

**Observed output:** 3,024 raw rows → 3,000 cleaned rows; 24 exact duplicate rows removed; 3,000 unique transaction IDs; 0 conflicting duplicate IDs. Cleaned statuses: 2,901 Captured, 86 Failed, 13 Pending. Failed reason counts: Insufficient balance 28, Incorrect UPI PIN 20, Bank server unavailable 18, Timeout 16, Limit exceeded 4. Remaining missing values: merchant_category 1,103 and failure_reason 2,914 (mostly non-failed rows; no imputation). Timestamp coverage is 2026-01-01 00:12:11 through 2026-03-31 23:35:29, timezone-naive. Amount range is 2–113,700 (source has no explicit currency column; UPI/INR context is stated in the supplied project description).

**Artifacts:** `training/preprocess_dataset.py`, `requirements-data.txt`, `data/upi_transactions_clean.csv`, `data/data_quality_report.md`. Pandas 2.3.3 was already available in the selected local Miniconda Python 3.13.9 runtime; no package was installed. Run from this project folder with `python training/preprocess_dataset.py` after installing `requirements-data.txt` into a suitable Python environment.

**Verification:** The preprocessing script completed and printed the counts above. This was a data-pipeline execution, not the application test suite; app tests were not run. The script fails closed if required columns are missing, invalid rows are found, or a transaction ID has conflicting payloads.

### Phase 3 — Database integration

**Completed:** Added SQLite persistence with `transactions`, `incidents`, `investigation_reports`, and `audit_logs` tables, source-aware constraints, foreign keys, and indexes. The cleaned SikhoNow file imports idempotently by transaction ID. The deterministic 90-row synthetic demo is also seeded into a separate source. `PAYPULSE_DATA_SOURCE=historical` is the default selected source; agents can use `PAYPULSE_DATA_SOURCE=synthetic` as the fallback. Added read-only paginated/filterable transaction APIs and moved backend agent transaction lookup, failed-payment listing and summary retrieval to parameterized SQLite queries. The synthetic fallback retains its prior diagnostic/incident behavior.

**Database/import state:** `data/paypulse.sqlite` was initialized with 3,000 `sikhonow_historical` transactions and 90 `synthetic_demo` transactions. The database and WAL/SHM files are excluded from Git. The import is repeated/upserted safely at startup from the cleaned CSV; if that CSV is unavailable, existing DB contents remain available and `/api/status` reports the import condition.

**Files changed/created:** `database.js`, `server.js`, `agent.js`, `.env.example`, `.gitignore`, `package.json`, `package-lock.json`; ignored runtime DB at `data/paypulse.sqlite`.

**Dependencies:** Installed `better-sqlite3` and `csv-parse` via npm. No test suite was run in this phase.

**Scope/known limitation:** Existing browser-side demo dashboard and local CSV import remain client-side for now; the new API and agent use database-backed retrieval. Wiring the dashboard to historical database-backed views is deferred to the later UI/analytics phases so its current synthetic demo behavior remains intact. Transaction queries currently support status, text, bank and UPI-app filters plus bounded pagination. No incident detector, analytics model, webhook event path, or ML model was added here.

**Manual verification commands:**

```powershell
node server.js
# In another PowerShell window:
Invoke-RestMethod http://127.0.0.1:8000/api/status
Invoke-RestMethod 'http://127.0.0.1:8000/api/transactions?source=historical&limit=5&offset=0'
Invoke-RestMethod 'http://127.0.0.1:8000/api/transactions?source=synthetic&status=Failed&limit=5'
```

Tests were not run, and no live Gemini request was made. Next is Phase 4: historical/data-source-aware dashboard analytics, with historical data explicitly labeled rather than presented as live traffic.

### Phase 4 — Payment analytics

**Completed:** Added `/api/analytics` backed by SQLite and a historical UPI dashboard section loaded from that API. It reports success/failure/pending counts and rates; bank and app totals/failure rates (with each group’s total as denominator); the exact observed failure-reason distribution; amount summaries; daily trends and hour-of-day patterns; technical/customer-related/unclassified counts; and historical anomaly/cluster signals.

**Definitions and safeguards:** Technical/customer-related labels are a keyword mapping over the source failure reason (`server`, `timeout`, `unavailable`, `gateway`, `network` → technical; `balance`, `pin`, `limit`, `auth` → customer-related; otherwise unclassified). Source reasons remain visible unchanged. Anomalies use historical hour buckets (>=3 failed records and failure rate >= the greater of overall rate + 10 percentage points or hourly mean + 3 standard deviations); bank/app clusters use >=3 failed rows for that dimension in the same timestamp hour. Signals are heuristic historical patterns only, not live monitoring or proof of an outage. Source timestamps remain timezone-naive.

**Files changed:** `database.js`, `server.js`, `app.js`, `PROJECT_PLAN.md`. Existing client-side synthetic dashboard remains available and is not relabeled as the historical source; a dedicated section calls out that SikhoNow records are synthetic historical data, not live transactions.

**Dependencies installed:** None in this phase; Phase 3 dependencies are unchanged.

**Verification:** No test suite or live provider request was run. The analytics route and rendered dashboard changes are implemented, but manual browser/API verification remains for the user’s verification commands below. Metrics derive from the SQLite historical source and the actual fields in the cleaned dataset; no attempt counts or outcome labels were added.

**Manual verification:** Start `node server.js`, then run `Invoke-RestMethod 'http://127.0.0.1:8000/api/analytics?source=historical'` in another PowerShell window and open `http://127.0.0.1:8000`. The “Historical UPI performance” panel should label the source and coverage dates.

Next is Phase 5: compare failure prediction models using only pre-outcome features, with chronological/imbalance-aware evaluation and no recovery-prediction claim without linked retry outcomes.

### Phase 5 — Machine learning

**Completed:** Added a reproducible training/evaluation script comparing Logistic Regression, Random Forest, and Gradient Boosting. It uses a chronological 80/20 split, excludes Pending rows from the binary target, balances classes for training, and excludes `status`, `failure_reason`, `txn_id`, and `user_id` from predictive input. Features are amount, hour/day-of-week, age group, state, device OS, UPI app, payer bank, transaction type, and merchant category (assuming these are known before outcome; this assumption is documented for production validation). The selected fitted preprocessing+model pipeline and evaluation JSON are saved under `models/`.

**Observed evaluation:** 3,000 cleaned rows, 2,987 terminal rows (2,901 Captured and 86 Failed), 13 Pending rows excluded. Chronological train: 2,389 rows / 66 failures through 2026-03-14 07:01:27. Test: 598 rows / 20 failures from 2026-03-14 09:36:53. Test failure prevalence baseline for average precision: 0.033.

| Model | Precision | Recall | F1 | ROC-AUC | PR-AUC (average precision) | Confusion [[TN,FP],[FN,TP]] |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Logistic Regression | 0.042 | 0.450 | 0.077 | 0.579 | 0.049 | [[373,205],[11,9]] |
| Random Forest | 0.000 | 0.000 | 0.000 | 0.511 | 0.055 | [[578,0],[20,0]] |
| Gradient Boosting | 0.024 | 0.200 | 0.042 | 0.448 | 0.072 | [[413,165],[16,4]] |

Gradient Boosting was selected by highest average precision on this chronological holdout (then recall/precision tie-breaks). At the fixed 0.5 threshold it found only 4/20 test failures and produced 165 false positives; the result is weak and not operationally useful. The PR-AUC is only modestly above the 0.033 prevalence baseline. This is a model-comparison artifact, not evidence suitable for production decisions.

**Files changed/created:** `training/train_failure_model.py`, `requirements-model.txt`, `models/payment_failure_pipeline.joblib`, `models/evaluation.json`, `data/model_evaluation_report.md`, `PROJECT_PLAN.md`.

**Dependencies installed:** None. The existing selected Python runtime already had Pandas 2.3.3, NumPy 2.2.6, scikit-learn 1.7.2 and joblib 1.5.2; `requirements-model.txt` pins these observed versions.

**Verification:** The training script ran twice reproducibly with the same split and scores. No application/unit test suite was run. No recovery model was trained; the dataset has no linked retries or recovery outcomes. Limitations: only 20 positive test examples; synthetic data; possible feature-availability assumptions; uncalibrated scores; no threshold tuning; chronological split is a single snapshot evaluation.

**Run commands (from project folder):**

```powershell
python -m pip install -r requirements-model.txt
python training/train_failure_model.py
```

Next is Phase 6: make the agent consume database/model evidence and add configurable Gemini/OpenAI provider support with mocked provider tests, without claiming unverified live integration.

### Phase 6 — Gemini and OpenAI agent integration

**Completed:** Refactored the agent into provider-configurable Gemini and OpenAI tool loops. Both use the same allowlisted, read-only tools: transaction lookup, payment statistics, actual failure reasons, bank performance, UPI apps, historical/stored incident signals, daily/hourly trends, offline failure scoring, and deterministic recovery policy. Returned evidence and tool arguments/results remain visible in the existing UI. Model scoring runs the saved Python pipeline through a bounded subprocess and explicitly labels its score uncalibrated. The system instruction identifies the selected source, rejects unsupported claims, and treats user questions/records as untrusted input.

**Configuration:** `AI_PROVIDER=gemini` or `AI_PROVIDER=openai`; credentials are read only server-side from `GEMINI_API_KEY` / `OPENAI_API_KEY`. Models use `GEMINI_MODEL` / `OPENAI_MODEL`. `PAYPULSE_PYTHON` can point to the Python interpreter containing the pinned model dependencies. OpenAI uses built-in Node `fetch`; no provider SDK dependency was added. `/api/status` reports selected provider/model and whether that provider key is configured, never the key itself.

**Safeguards:** Existing server request constraints remain (same-origin JSON, 4 requests/minute, one active investigation, 4 KB request body). Added question length/control-character checks, strict transaction ID/tool argument validation, allowlist enforcement, max five provider rounds, max 12 total tool calls, bounded evidence payload, fetch timeout, and safe provider error messages. No tool can create, retry, refund, or message about a payment.

**Files changed/created:** `agent.js`, `training/predict_failure.py`, `server.js`, `.env.example`, `app.js`, `tests/agent.test.js`, `PROJECT_PLAN.md`.

**Dependencies installed:** None for provider support. Python inference relies on the pinned dependencies in `requirements-model.txt` and the Phase 5 artifact.

**Verification:** The Node test suite passed 16/16 tests, including mocked Gemini and OpenAI multi-step function-call round trips, tool allowlisting, source-specific records, model dispatch, and bounded loops. A separate live Gemini investigation against the historical source succeeded using gemini-3.5-flash-lite and completed two tool calls. This confirms only that request path at that time; OpenAI live integration remains unverified. Local model outputs remain uncalibrated and are not recovery predictions.

Next is Phase 7: consult current official Razorpay docs, then implement test-mode webhooks with signature verification and idempotent event persistence only; no real payments.

### Phase 7 — Razorpay test-mode integration

**Official documentation consulted:** Razorpay’s [About Webhooks](https://razorpay.com/docs/webhooks) states test/live URLs are separate, signatures use `X-Razorpay-Signature`, and duplicate deliveries are expected. [Validate and Test Webhooks](https://razorpay.com/docs/webhooks/validate-test) requires HMAC-SHA256 over the raw body, event ID deduplication via `x-razorpay-event-id`, and tolerance for out-of-order events. [Payments Webhook Events](https://razorpay.com/docs/webhooks/payments) documents payment.authorized/captured/failed/pending and notes entity snapshots can arrive after state changes.

**Completed:** Added a disabled-by-default test-only webhook route at `POST /api/webhooks/razorpay/test`. It requires `RAZORPAY_WEBHOOK_MODE=test`, a server-side test webhook secret, JSON and signature. It verifies HMAC-SHA256 against raw bytes with constant-time comparison, validates event ID and supported event/payload fields, deduplicates by Razorpay event ID, stores sanitized verified events in the separate `razorpay_test_events` table, and projects normalized test payment state into the `razorpay_test` transaction source. Provider event timestamps gate updates so older deliveries do not overwrite newer state. AI/transaction APIs can select `razorpay_test` separately. No Razorpay API keys or outbound payment calls were added.

**Files changed/created:** `webhook.js`, `database.js`, `server.js`, `.env.example`, `tests/webhook.test.js`, `PROJECT_PLAN.md`.

**Dependencies installed:** None; Node crypto primitives implement HMAC and constant-time comparison.

**Verification:** Signature, malformed signature, disabled mode, event persistence, test source mapping, and duplicate delivery tests pass as part of the test suite. No real Razorpay webhook was received. The server remains bound to localhost; Razorpay’s docs say a localhost endpoint cannot receive deliveries directly, and this work did not expose or deploy a public endpoint. A configured external Test-mode HTTPS URL and dashboard event subscription are still required for a real test-mode delivery.

Next is Phase 8: finish the source-aware dashboard experience, persistent audit display, database explorer, model evaluation view, and safe report export.

### Phase 8 — Frontend refinement

**Completed:** Added a source-aware database transaction explorer with search, status/bank/app filters, pagination, row evidence view, and current-page CSV export. The explorer keeps historical SikhoNow, synthetic demo, and Razorpay test events distinct. The historical analytics and ML comparison cards are visible alongside the existing payment overview and synthetic dashboard. AI status reflects the configured provider and selected source. Dashboard audit actions are persisted through a same-origin API and read back from SQLite. Existing simulated human review controls remain; they do not execute payment operations.

**Files changed:** `app.js`, `server.js`, `database.js`, `PROJECT_PLAN.md`.

**Dependencies installed:** None.

**Verification:** No automated tests were run specifically for the new UI routes at Phase 8 completion; Phase 9 later exercised the HTTP routes. Manual browser verification was performed during the final Phase 9 pass. The dashboard continues to provide exported analysis and audit JSON; database export currently exports the filtered page rather than all records.

Next is Phase 9: comprehensive tests/security review for database import/query, mocked AI providers, webhook signatures/idempotency, frontend/API behavior and secret exclusion.

### Phase 9 — Testing and security

Inspect data types, missingness, duplicate IDs/records, value domains, status/failure-reason combinations, and parseability. Use Python/Pandas to create a reusable, parameterized preprocessing script. Define duplicate-removal rules based on validated transaction identity and content; retain an audit trail/counts for removed rows. Normalize timestamps, INR amounts and statuses while preserving source failure reasons. Missing values must remain missing or be handled only with documented semantics. Do not create attempt counts or recovery outcomes. Write cleaned data to a separate output path, never overwrite the source. Produce a data-quality/EDA report and include SikhoNow CC BY 4.0 attribution.

### Phase 3 — Database integration

Add SQLite schema for transactions, incidents, investigation reports and audit logs, with constraints and indexes aligned to actual fields. Import the cleaned data idempotently and keep source provenance. Add database-backed, parameterized filtering and pagination. Migrate backend retrieval away from hardcoded rows while retaining a clearly labeled optional synthetic fallback. Keep historical dataset rows separate from future test-mode event data.

### Phase 4 — Payment analytics

Build analytics from database queries for success/failure rates, bank, UPI app, failure-reason, amount, hourly/daily trends, technical/customer-related categories, and incident/anomaly candidates. Show counts, denominators, data source and historical time range; do not imply that the SikhoNow history is live payment traffic. Only classify failure types where the source data supports a documented mapping.

### Phase 5 — Machine learning

Profile cleaned labels and chronological coverage before selecting a prediction target. Compare Logistic Regression, Random Forest and a justified additional classifier with imbalance-aware evaluation. Restrict inputs to features available before payment outcome; exclude `status` and `failure_reason` from predictive features. Use chronological evaluation where timestamps allow and report precision, recall, F1, ROC-AUC, PR-AUC and confusion matrices, including support counts. Save reproducible artifacts/scripts. Do not train recovery prediction without linked retry outcomes; document synthetic-data and rare-failure limitations. No metrics are assumed in advance.

### Phase 6 — Gemini and OpenAI agent integration

Refactor read-only tools to query the database and model for transaction lookup, statistics, failure reasons, bank/app analysis, incident detection, trends, failure probability and policy lookup. Support `AI_PROVIDER=gemini|openai`, backend-only secrets, bounded requests, validation, timeouts, safe error handling, and prompt-injection defenses. Keep actual calls/results/evidence visible in the UI without exposing hidden model reasoning. Mock both provider lifecycles in tests; only report live verification after a successful real request.

### Phase 7 — Razorpay test-mode integration

Consult current official Razorpay docs before implementation. Add test-mode event/webhook ingestion, signature verification, idempotency, separate event persistence and status reconciliation. Expose test transactions to read-only investigation. Never execute real money movement; require human review for recovery recommendations. Validate signatures and replay behavior with mocks.

### Phase 8 — Frontend refinement

Evolve the current dashboard rather than replacing it wholesale. Add overview, transaction explorer, failure/bank/app analytics, incidents, AI workspace with evidence, ML evaluation, human review, audit logs and report export. Clearly badge historical dataset, synthetic demo and Razorpay test-mode sources; ensure responsive layout and real interactions.

### Phase 9 — Testing and security

Add/run unit and integration coverage for import, database, API/provider tool loops, error cases and webhook signatures/idempotency. Validate frontend flows. Audit secret handling, Git exclusions, leakage, source labeling and metric definitions; fix discovered issues and record limits. No actual provider key should be required for mocks.

### Phase 10 — GitHub, deployment and Razorpay application

Complete README/setup and architecture, source/license attribution, run instructions, security boundaries and limitations. Prepare but do not publicly deploy without explicit approval. Recommend affordable hosting with assumptions, create a concise two-minute demo script, and prepare interview questions/explanations grounded in implemented code and measured results only.

## Phase 1 manual verification

PowerShell commands used/available for rechecking dataset location and raw CSV shape:

```powershell
Get-ChildItem -LiteralPath .. -Filter *.csv -File -Recurse
$rows = Import-Csv -LiteralPath ..\upi-transactions.csv
$rows.Count
$rows[0].PSObject.Properties.Name
```

The application itself was not started, tests were not run, and no application functionality was changed in this phase.

### Phase 9 — Testing and security (complete)

**Implemented:** Added Node tests for source-aware SQLite queries, API behavior, provider tool loops with mocked Gemini/OpenAI responses, demo rules, and Razorpay raw-body signature/idempotency handling. Added Python unit tests for preprocessing and model pipeline behavior. Removed the legacy synthetic recovery-propensity calculation and its browser script dependency; the investigation UI and CSV now say recovery is not modeled because linked retry outcomes do not exist. Updated source labels and guarded review wording.

**Verification:** npm test passed 16/16 tests. Python unittest discovery passed 3/3. node --check passed for engine.js, app.js, agent.js, and server.js. git diff --check found no whitespace errors (only expected Git LF-to-CRLF notices). Secret review found no recognized provider-key patterns; .env is ignored by Git. API/browser smoke checks earlier in Phase 8 observed historical totals and transaction retrieval. No live AI call or real Razorpay webhook was run.

**Limitations:** Automated UI browser coverage is not present. Mock tests do not validate live provider behavior or external webhook reachability. The final pass also fixed the investigate route to require the selected provider key (rather than always requiring Gemini) and added a regression test. Dataset/model limitations remain as documented in the Phase 5 evaluation report.

### Phase 10 — Documentation and deployment preparation (complete)

**Implemented:** Replaced stale setup text with an end-to-end README covering Windows setup, Python environments, data/model reproducibility, sources, routes, model metrics and limits, test-mode webhook setup, security, architecture, interview prompts, and a two-minute demo script. Added current hosting direction without deploying. Updated the project status checklist.

**Dependencies installed in Phase 10:** None.

**Verification:** README instructions and metrics were reconciled against the current scripts, environment template, evaluation report, API routes, and tests. No GitHub push, public publication, hosted deployment, external key configuration, or live Razorpay setup was performed.

**Remaining before any public demo:** The user should supply/configure credentials locally (never in chat), choose an access-controlled host and persistent database strategy, verify provider calls and a Razorpay Test Mode delivery where desired, and explicitly approve publication/deployment. Those actions are not part of this completed local implementation.
