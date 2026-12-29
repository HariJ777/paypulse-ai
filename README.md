# PayPulse — payment failure investigation prototype

PayPulse is a portfolio prototype for investigating payment outcomes with source-aware analytics, an offline failure classifier, read-only AI tools, and a Razorpay **test-mode-only** webhook receiver. The supplied UPI dataset is synthetic historical data; the seeded dashboard demo is synthetic; webhook events are test-mode data. These sources stay separate. PayPulse is not affiliated with Razorpay, and it does not initiate, retry, refund, or otherwise move money.

## Requirements

- Windows PowerShell (commands below), macOS, or Linux
- Node.js 20+
- Python 3.10+ for preprocessing/model training and model inference; install the exact dependency pins in the relevant requirements file
- An optional Gemini or OpenAI API key for live AI investigations. Dashboard, data APIs, and offline reports work without an AI key.

## Quick start (Windows)

~~~
Set-Location C:\Users\harin\Downloads\PayPulse-MVP\PayPulse-Gemini
npm ci
Copy-Item .env.example .env
notepad .env
npm start
~~~

Open <http://127.0.0.1:8000>. Keep the PowerShell process running; press Ctrl+C to stop the server. The server binds to loopback by default. Do not commit .env.

AI_PROVIDER=gemini is the default. Put your key only in local .env:

~~~
AI_PROVIDER=gemini
GEMINI_API_KEY=your_private_key
GEMINI_MODEL=gemini-3.5-flash-lite
PORT=8000
PAYPULSE_DATA_SOURCE=historical
~~~

Or choose OpenAI:

~~~
AI_PROVIDER=openai
OPENAI_API_KEY=your_private_key
OPENAI_MODEL=gpt-4.1-mini
~~~

Only the selected provider is called. Keys remain on the backend and are never returned by status APIs. Keep credentials out of chat, screenshots, source control, browser code, and issue reports. Provider model names and availability can change; use a currently supported model for your account. Live calls send the investigation prompt and the tool evidence needed to answer it to the selected provider. Use synthetic data only.

### Python environment (Windows)

To recreate data/model dependencies in an isolated environment:

~~~
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements-data.txt
python -m pip install -r requirements-model.txt
~~~

The application runs model inference with Python. If the environment cannot find Python, set PAYPULSE_PYTHON in .env to the full interpreter path, for example:

~~~
PAYPULSE_PYTHON=C:\Users\harin\Downloads\PayPulse-MVP\PayPulse-Gemini\.venv\Scripts\python.exe
~~~

## Reproducible data and model commands

The original dataset is expected at ../upi-transactions.csv relative to this project. It is not downloaded by the application. The preprocessing script writes a separate output and report; it does not overwrite the source:

~~~
python training/preprocess_dataset.py
python training/train_failure_model.py
python -m unittest discover -s tests -p 'test_*.py'
~~~

The cleaned-data snapshot is data/upi_transactions_clean.csv; SQLite is created/imported on server startup at data/paypulse.sqlite and is intentionally Git-ignored. The scripts accept command-line paths; run python training/preprocess_dataset.py --help or python training/train_failure_model.py --help to see supported overrides.

Dataset attribution: SikhoNow, [Python UPI Transactions EDA](https://sikhonow.in/projects/python-upi-transactions-eda), synthetic dataset supplied under CC BY 4.0. Attribute SikhoNow and retain the source link when redistributing. The cleaned dataset preserves observed source failure reasons and nulls; it does not add retries, attempt counts, or recovery outcomes. See [data/data_quality_report.md](data/data_quality_report.md).

## What the prototype does

- Imports and queries the cleaned SikhoNow history in SQLite, with filtering, pagination, source provenance, and audit records.
- Separates historical data, the optional synthetic demo, and Razorpay test-mode events.
- Calculates historical success/failure/pending counts and rate, amount summaries, time trends, bank/app/reason breakdowns, and incident candidates. Historical results are not live traffic.
- Compares Logistic Regression, Random Forest, and Gradient Boosting using a chronological holdout. The selected artifact is a **failure-label classifier**, not a recovery model. It is not a production decision system.
- Provides bounded, read-only Gemini/OpenAI tool calling. The UI shows tool calls and returned evidence, not hidden chain-of-thought. Tools cannot initiate payment actions.
- Verifies Razorpay test webhook signatures over raw request bytes, deduplicates event IDs, and stores test events separately. It does not call Razorpay payment APIs.
- Records review decisions as human-review simulation/audit entries. A review action does not send a message or change a payment.

### Architecture

~~~mermaid
flowchart TD
  UI[Browser dashboard] --> API[Node.js HTTP API]
  API --> DB[(SQLite)]
  CSV[Cleaned SikhoNow CSV] --> Importer[Validated import]
  Importer --> DB
  Demo[Seeded synthetic demo] --> DB
  Hook[Razorpay test webhook] --> Verify[Raw-body HMAC + event ID dedupe]
  Verify --> TestEvents[(Separate test events and transactions)]
  API --> Agent[Bounded read-only tool dispatcher]
  Agent --> Gemini[Gemini provider]
  Agent --> OpenAI[OpenAI provider]
  Agent --> Model[Offline failure classifier]
  Model --> Artifact[Saved sklearn pipeline]
  API --> Audit[(Investigation and audit records)]
~~~

Key files: server.js (HTTP/API and limits), database.js (SQLite schema/queries/import), agent.js (provider and allowlisted tool loops), webhook.js (test webhook validation), engine.js (demo validation/rules), training/preprocess_dataset.py, training/train_failure_model.py, and app.js (existing dashboard enhancements).

## Model result and limitations

The cleaned dataset has 3,000 rows: 2,901 captured, 86 failed, and 13 pending. Pending is excluded from the binary terminal-label model. The chronological test set has 598 rows, including 20 failures (3.3% prevalence; baseline average precision 0.033). Recorded evaluation from the current artifact:

| Model | Precision | Recall | F1 | ROC-AUC | PR-AUC (average precision) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Logistic Regression | 0.042 | 0.450 | 0.077 | 0.579 | 0.049 |
| Random Forest | 0.000 | 0.000 | 0.000 | 0.511 | 0.055 |
| Gradient Boosting (selected by holdout AP) | 0.024 | 0.200 | 0.042 | 0.448 | 0.072 |

These are weak, unstable results from synthetic data with few failures. The selected model has poor precision and ROC-AUC below 0.5 at the reported evaluation. Scores are not calibrated, and the fixed 0.5 threshold was not tuned on the holdout. This does not establish real payment performance, bank causality, recoverability, retry success, or revenue loss. No recovery model is trained because linked retry outcomes are unavailable. Full details and confusion matrices are in [data/model_evaluation_report.md](data/model_evaluation_report.md).

## API routes

- GET /api/status — selected source/provider readiness without secrets
- GET /api/transaction-options — available filter options
- GET /api/transactions — source-aware filtered, paginated records
- GET /api/analytics — source-aware analytics
- GET /api/model — saved failure-classifier evaluation metadata
- GET /api/audit and POST /api/audit — read/write investigation audit entries
- POST /api/investigate — bounded read-only AI investigation
- POST /api/webhooks/razorpay/test — test-only signed webhook ingestion

## Razorpay test webhook setup

The webhook route is disabled unless both environment settings are explicitly configured:

~~~
RAZORPAY_WEBHOOK_MODE=test
RAZORPAY_TEST_WEBHOOK_SECRET=your_dashboard_test_webhook_secret
~~~

Configure a Razorpay **Test Mode** webhook endpoint and subscribe only to the payment events needed for the demo. Use the dashboard-generated webhook secret, not an API key. Razorpay cannot deliver to localhost directly; a real webhook delivery requires a reachable HTTPS endpoint. Never expose a development server casually. Test locally with mocked signature tests or a controlled test-only tunnel. Verify the current official instructions before configuring an endpoint: [Razorpay webhook overview](https://razorpay.com/docs/webhooks), [validation and testing](https://razorpay.com/docs/webhooks/validate-test), [payment events](https://razorpay.com/docs/webhooks/payments). No public endpoint was deployed as part of this project.

## Test and verify locally

~~~
npm test
python -m unittest discover -s tests -p 'test_*.py'
~~~

Node tests use temporary SQLite databases and mocked Gemini/OpenAI responses. Python tests cover preprocessing and model pipeline behavior. In addition, one live Gemini investigation was completed successfully against the historical source using gemini-3.5-flash-lite; the response completed with two tool calls. This verifies that configured Gemini request path, not OpenAI, future calls, or a Razorpay webhook. To inspect health/data manually while the server is running:

~~~
Invoke-RestMethod http://127.0.0.1:8000/api/status
Invoke-RestMethod 'http://127.0.0.1:8000/api/analytics?source=historical'
Invoke-RestMethod 'http://127.0.0.1:8000/api/transactions?source=historical&limit=5'
~~~

## Two-minute demo script

1. **0:00–0:20 — Set context.** “PayPulse separates a synthetic historical dataset, an optional seeded demo, and Razorpay test events; nothing here processes payments.”
2. **0:20–0:45 — Inspect history.** Show the 3,000-row historical overview and transaction explorer. Call out 86 failed and 13 pending rows and the historical date range.
3. **0:45–1:10 — Explain evidence.** Filter for a failed transaction, show its original reason and bank/app/time context, and explain that the source does not contain retry outcomes.
4. **1:10–1:30 — Investigate with AI.** Run a prompt such as “Summarize the evidence for this failure and what needs human verification.” Expand the actual read-only tool calls and results. If no private key is configured, explain the mocked tests rather than implying a live call.
5. **1:30–1:50 — Show model rigor.** Display chronological model comparison and the weak precision/recall results. State why the classifier is advisory and why no recovery model exists.
6. **1:50–2:00 — Safety.** Show test-mode webhook/audit or human review simulation. Emphasize no real payment operation is available.

## Interview explanation prompts

- **Why an agent?** It can choose among a fixed set of read-only diagnostic tools and gather evidence over multiple bounded rounds; tool results, not invented statistics, ground the response.
- **How are source boundaries maintained?** SQLite stores source identifiers, queries require a source selection, webhook events use a separate event table, and the UI labels historical/demo/test data.
- **Why chronological evaluation?** It better approximates predicting later records from earlier history and avoids randomly mixing future examples into training. The holdout remains very small.
- **Why no recovery predictor?** No linked retry attempts or outcomes exist, so a recovery target would be fabricated.
- **What does webhook security do?** HMAC-SHA256 is checked against the exact raw payload with constant-time comparison; event IDs deduplicate retries; event timestamps prevent older deliveries replacing newer projected state.
- **What would be required before production?** Real representative labeled data, reliable outcome definitions, calibration and threshold/impact validation, auth/tenant isolation, durable managed database and backups, monitoring, privacy review, and human-approved operational policies.

## Deployment direction (not deployed)

For a low-cost portfolio demo, first prefer a recorded local demo or a private, access-controlled deployment. A single Node web service can host the UI and API. SQLite requires a durable persistent volume and a single-writer design; ephemeral filesystems lose the database on restart/redeploy. Render documents persistent disks and currently lists disk storage at $0.25/GB-month; compute is additional and plans/prices can change ([pricing](https://render.com/pricing), [persistent disks](https://render.com/docs/disks)). Railway currently describes a $5/month Hobby minimum/usage credit; verify current terms and storage persistence ([pricing](https://railway.com/pricing), [billing docs](https://docs.railway.com/pricing/understanding-your-bill)). For a multi-user or production-like setup, replace local SQLite with a managed database, add authentication and authorization, rate limits per user, backups, secret management, monitoring, and webhook replay/incident runbooks. Cost depends on region, always-on compute, storage, egress, AI calls, and current provider terms. No deployment configuration has been applied and nothing has been published.

## Security and known limitations

- Never put provider or webhook secrets into frontend code, tracked files, screenshots, or chat. .env and the SQLite database are ignored by Git.
- AI access is bounded and read-only. Prompt injection is treated as untrusted input; tools are allowlisted and capped. The provider can still produce incorrect explanations.
- Test webhook ingestion is disabled by default, signature-gated, and idempotent. It is not a payment execution integration.
- Historical data is synthetic and has only 86 failed examples. Results must not be presented as live merchant performance.
- The model is an offline failure-label experiment with weak holdout results, not a calibrated score or recovery predictor.
- SQLite is suitable for this local prototype, not a horizontally scaled multi-instance deployment without a database redesign.
- One live Gemini investigation using gemini-3.5-flash-lite succeeded with two tool calls. OpenAI live calls and an actual Razorpay webhook have not been verified. Unit/integration coverage otherwise uses mocks.

## License and attribution

Application source is provided for portfolio/interview use. The SikhoNow dataset and derived cleaned data retain the source's stated CC BY 4.0 terms and attribution: SikhoNow, [Python UPI Transactions EDA](https://sikhonow.in/projects/python-upi-transactions-eda). Confirm source-page attribution requirements when redistributing. Third-party providers and dependencies retain their own terms.
