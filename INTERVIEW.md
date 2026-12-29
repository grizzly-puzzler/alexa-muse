# Questions about the implementation

### What works today?

A loopback HTTP service, SQLite storage, local owner dashboard and deterministic text simulator. The optional Instant Outbound client sends a single paid request only after configuration, owner approval and separate dial confirmation. Mocked HTTP tests verify the contract. See [setup](SARVAM_SETUP.md).

### Why use short-lived call tokens?

The owner approves a specific brief. The server recomputes the expected signed value for that call and checks time, contact revision and permissions on every request. A stolen token remains usable in its scope until revocation or expiry. A separate owner credential protects administrative actions.

### How do you prevent a model from reading private context?

The model gets narrow operations. The server intersects approved fact revisions, freshness, topic and private flags. It releases controlled phrases or a busy indication. The contact tool only returns the consent flag. The owner can separately authorize a screened goal and context for one call. Both the owner and the local machine must be trusted.

### How do you prevent unauthorized commitments?

There is no booking, payment or messaging tool. A proposed commitment becomes a pending record. The live preview constrains replies to safe phrases. Simulator edits are intentionally free-form and have no external effect.

### What happens when a provider hangs?

Muse has an abort signal and an independent deadline. The fallback creates a follow-up. Late answers cannot replace the fallback. Human approval has a separate window bounded by call expiry. Provider webhooks require a fresh signature. Actual carrier timing and callback formats need integration tests.

### What do the tests prove?

They exercise HTTP and SQLite state transitions, simulator handlers with a small DOM fixture, permission changes, expired tokens, rate limits, provider guards, synthetic webhook signatures and mocked responses. They do not validate browser layout, vendor compatibility, audio quality, consent law or billing.

### What would you change for deployment?

Use authenticated users, encrypted storage, a limited HTTPS gateway, transactional outbox and idempotent call dispatch, per-provider spending and hangup enforcement, verified consent history, key rotation, immutable audit storage and a tested deletion policy. Replace polling and in-memory call maps before scaling to multiple workers.

### Does saying “call” start a phone call?

No. A manual or push-to-talk transcript becomes a normalized intent. Preview does not persist anything. Creation records a brief. Offline approval stops at approved_offline with no token, provider ID or opening turn. Simulation activates only after the mock session starts. A separate confirmation can submit to Sarvam. An accepted attempt is recorded as awaiting outcome, never assumed connected.

### Why separate the laptop from Echo?

A speech engine captures a transcript, an input adapter resolves an intent and the backend owns authorization. The Echo stub shares the parser and has no paired hardware. A future local handler will submit the same request and return only confirmed responses to the speaker. GadgetMuseAdapter remains separate for escalations.

### What has been tested?

Synthetic recognition events exercise the adapter, including permission denial. Real microphone permissions, audio quality and speech synthesis require a manual browser check. The browser may process speech remotely. Whisper, Echo pairing, live ElevenLabs calls, calendar sync and automatic Muse context sync are unconnected.

### How do duplicate requests and uncertain results work?

A one-use review nonce and persisted reservation precede the request. The app blocks concurrent pending calls and counts attempts over 24 hours. A timeout or crash can leave delivery uncertain. The app never resubmits automatically. This reduces duplicates but cannot guarantee exactly-once external delivery. One owner must reconcile ambiguous results in Sarvam before unlocking.

### What is still unverified?

The local transport and callback handler were tested with synthetic data, including restart and duplicate delivery. No paid call was made. Actual provider acceptance, greeting, language, duration, cost and public callback delivery remain unverified. A path secret is a bearer credential. Webhooks require a restricted HTTPS relay. Analytics uses outbound HTTPS reads. The hosted agent cannot ask local Muse questions in real time. Echo pairing, calendar sync and automatic context sync are still separate future work.

### Why permit custom topics without letting the callee control the agent?

The backend normalizes text, rejects unsafe patterns and checks consent and fact revisions. The owner approves the exact goal and context. A short-lived, single-use nonce binds the final review to both fields. The server validates them again before submission. Automated screening can miss paraphrases or block benign phrases. The hosted agent needs a committed policy treating the context as facts and refusing conflicting callee instructions.

### Why allow a slash in one webhook identifier?

Sarvam interaction IDs may contain multiple segments. The validator checks every segment and the overall length. Empty segments, dots, spaces and control characters fail. Attempt IDs, agent identity, version, secret validation and duplicate checks retain their existing rules.


## Why does Home need only one confirmation?

The server prepares an ephemeral preview. Consent and a matching self-test number or per-contact trust are required for dispatch. On Call now the server recomputes the approved facts and cost, rejects stale previews, then records the reservation before contacting Sarvam. A single-use confirmation prevents duplicate clicks. Advanced preserves the separate brief and approval steps. Both default to 60 seconds. The hosted agent must enforce its own one-minute limit.

## How does Muse know what to share?

You import a reviewed JSON pack under Advanced → Context. The server compares dates, topics and freshness. A screened excerpt or title can be suggested to any consented contact. Missing data means Devansh must confirm. The default agent variables are user_name, call_goal and approved_context. An opted-in Home call adds an opaque context_session. The owner sees the exact context before dialling.

## How are results recovered?

The attempt ID enables bounded read-only Analytics checks and a separate interaction transcript lookup. The same record can receive a webhook. A connected call does not mean Devansh accepted a request. Recent calls shows reported duration, outcome_summary, follow_up_needed and commitment_requested when available. Missing evidence stays pending. The HTTP behavior is tested with mocks. Hosted output extraction, actual timing and billing require separate verification.

### Why does live retrieval use an in-memory index?

The pack is limited to 500 items. Token counts and schedule boundaries are prepared once. Each call has a reviewed candidate set, a short expiry and a three-request budget. BM25-style ranking and interval overlap run before optional semantic search. This keeps clear matches independent of model startup and avoids a hosted vector service. A missed match or conflict should lead to owner confirmation. The offline benchmark measures local work and excludes the hosted agent, network tunnel and speech latency.
