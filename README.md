# PayPulse — Gemini Payment Failure Intelligence Agent

An independent fintech portfolio prototype combining an LLM-powered tool-calling agent, traditional ML, deterministic payment analytics and human-reviewed recovery recommendations. Not affiliated with Razorpay; no real payments are processed.

## Run on Windows

1. Install Node.js 20 or newer if needed.
2. Extract this ZIP and open PowerShell inside the `PayPulse-Gemini` folder.
3. Create a Gemini API key at https://aistudio.google.com/apikey using your Google account. Check the project has free-tier access and do not enable billing if you only want free usage.
4. Copy the environment template:

```powershell
Copy-Item .env.example .env
notepad .env
```Copy-Item .env.example .env
notepad .env

5. Enter your own key in `.env`:

```dotenv
GEMINI_API_KEY=YOUR_KEY_HERE
GEMINI_MODEL=gemini-3.5-flash-lite
PORT=8000
```

Do not include or upload your actual key in a repository, screenshot, recording, or chat. The server reads the key locally; it never serves the file or returns the key to the frontend.

6. Run (no npm package installation is required):

```powershell
node server.js
```

7. Open http://127.0.0.1:8000 in your browser. In the **Ask PayPulse** section, click a sample question then **Run AI investigation**. With no key, the base dashboard still works and the agent reports that it is not configured.

Official model info: https://aistudio.google.com/docs/models/gemini-3.5-flash-lite

Free-tier access is subject to account/project eligibility, model availability and quota. The application has no control over Google's billing; keep your project unbilled for free-only testing. If you see 403, confirm your key and project/model access; if 429, check the quota and wait before trying again. The Gemini model can be changed through the environment setting without code edits. Each run has at most five API calls, twelve tool executions and a bounded output. All user questions are sent to Google; free-tier content may be used for product improvement. Use synthetic information only.

## What makes it agentic?

The LLM chooses which diagnostic functions to call, produces function arguments, receives results from the Node.js server, and can request more tools before returning a report. This is not a prompt-only chatbot. The UI displays the actual function calls and returned facts, not model thoughts.

The available tools are read-only:
- summarize_payments — exact metrics for the synthetic dataset.
- detect_incidents — recent repeated transient failure signals.
- inspect_payment — evidence, synthetic ML score, and recommended review action.
- list_failed_payments — selective, bounded failure listing.
- get_recovery_policy — deterministic safety rules.

## Architecture

```text
Browser UI (HTML / CSS / JavaScript)
              |
              v
Node.js /api/investigate
              |
              v
   Gemini Interactions API
             /   \
      tool request  final report
            |
            v
  Allowlisted read-only functions
            |
    +-------+-------+
    |               |
    v               v
Synthetic demo   Logistic regression
payment data     (recovery propensity)
    |
    v
Deterministic policies and tool evidence
    |
    v
UI report and actual tool activity
```

- `server.js`: loopback-only HTTP server, secure environment loading, API route and local rate limits.
- `agent.js`: model-driven function calling; stateless request replay; allowlisted, bounded tool dispatch.
- `index.html`, `styles.css`, `app.js`: dashboard, AI investigation and visible tool activity.
- `engine.js`: validation, deterministic incident rules, model inference and safety policy.
- `training/train_model.py`: reproducible standard-library logistic regression training.
- `model.js`: generated model coefficients and holdout metadata.
- `tests/`: automated tests for the deterministic engine and the mocked agent lifecycle.

## Two-minute demonstration

1. Show the overview of 90 synthetic attempts and the problem of diagnosing failures.
2. Ask: “Find the biggest recent incident and suggest safe next steps.”
3. Expand Gemini's actual tool results. Explain why the model chooses tools instead of guessing figures.
4. Select a failed payment and ask the agent to inspect it. Show why pending or risk-blocked payments cannot be automatically retried.
5. Show human review workflow and audit trail. Approval is simulated and does not move money.
6. Explain how you would connect signed test-mode webhooks and reconcile terminal status in production.

## Testing

```powershell
npm test
```

Tests use injected mock Gemini responses to test a complete tool-call round trip and maximum iterations without an API key or paid calls. They do not verify your real Google API key or Google's live response. After configuration, perform an actual investigation with Google to verify the integration.

The classical ML model is retrainable:

```powershell
python training/train_model.py
```

It uses amount, attempts, age, payment method and reported failure code. Training uses 4,800 simulated records; holdout uses 1,200 simulated records. Accuracy 80.58%, precision 64.41%, recall 73.85%, Brier score 0.1351 on simulated data only. Scores are not calibrated on real payments and are not revenue forecasts.

## Local CSV analytics

The original dashboard accepts an anonymous CSV with fields `id,method,amount,minutes,attempts,status,code`; the Sample CSV button downloads a valid file. Methods: UPI, Card, Net banking, Wallet. Status: Captured, Failed, Pending. Failure codes: BANK_TIMEOUT, GATEWAY_ERROR, INSUFFICIENT_FUNDS, AUTH_FAILED, RISK_BLOCK, UNKNOWN. Positive INR values; 1–5 integer attempts; 0–120 minutes. Maximum 5,000 rows and 2 MB. CSV data and audit decisions stay in the browser/session. The Gemini agent is disabled for imported datasets and the server only knows the fixed synthetic demo. Reset the demo to use it again.

## Safety and limitations

- No live payment APIs, actual credentials, payments, refunds, or notifications. Gemini cannot execute money-moving operations.
- The LLM can make mistakes even with tools. The UI labels the model report as advisory and shows its evidence. It does not automatically draft or approve a payment action.
- The synthetic ML score and incident thresholds are teaching demonstrations, not validated production systems. Failed attempt amount is not confirmed revenue loss, and a cluster is not confirmation of a provider outage.
- The Gemini integration keeps the key server-side and sends the minimal synthetic tool results and user question to Google. Do not enter PII or financial credentials. The project server binds to localhost only and is not production-ready.
- Before making a public demo, add hosted server authentication or strict per-user quotas, secure secret configuration, usage monitoring, and a safe demo plan. A public site with your key may exhaust your quota. Alternatively, record a two-minute video of the local working integration.

Gemini implementation references:
- https://aistudio.google.com/docs/function-calling
- https://aistudio.google.com/docs/interactions-overview
- https://aistudio.google.com/api-reference/interactions-api/create-interaction
- https://aistudio.google.com/docs/api-key

## Next milestones
- Configure your own key and verify a live Gemini investigation.
- Add Razorpay test-mode webhook ingestion, signature verification, reconciliation and idempotency, with mock integration tests.
- Verify the complete demo, upload code without secrets to GitHub, and record the demo for Razorpay. Be transparent about AI assistance and able to explain the code.
