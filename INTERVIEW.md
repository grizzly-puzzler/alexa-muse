# Questions about the implementation

### What works today?

A loopback HTTP service, SQLite storage, local owner dashboard and deterministic text simulator. Real API-shaped requests are constructed in offline adapter tests. There is no live audio, Echo pairing, real outbound provider transport, calendar connector or automatic Muse context sync.

### Why use short-lived call tokens?

The owner approves a specific brief. The server recomputes the expected signed value for that call and checks time, contact revision and permissions on every request. A stolen token remains usable in its scope until revocation or expiry. A separate owner credential protects administrative actions.

### How do you prevent a model from reading private context?

The model gets narrow operations. The server intersects approved fact revisions, audiences, freshness, topic and private flags. It releases controlled phrases or a busy indication. The contact tool only returns sharing level. Free-form text stays local. Both the owner and the local machine must be trusted.

### How do you prevent unauthorized commitments?

There is no booking, payment or messaging tool. A proposed commitment becomes a pending record. The live preview constrains replies to safe phrases. Simulator edits are intentionally free-form and have no external effect.

### What happens when a provider hangs?

Muse has an abort signal and an independent deadline. The fallback creates a follow-up. Late answers cannot replace the fallback. Human approval has a separate window bounded by call expiry. Provider webhooks require a fresh signature. Actual carrier timing and callback formats need integration tests.

### What do the tests prove?

They exercise HTTP and SQLite state transitions, simulator handlers with a small DOM fixture, permission changes, expired tokens, rate limits, provider guards, synthetic webhook signatures and mocked responses. They do not validate browser layout, vendor compatibility, audio quality, consent law or billing.

### What would you change for deployment?

Use authenticated users, encrypted storage, a limited HTTPS gateway, transactional outbox and idempotent call dispatch, per-provider spending and hangup enforcement, verified consent history, key rotation, immutable audit storage and a tested deletion policy. Replace polling and in-memory call maps before scaling to multiple workers.

### Does saying “call” start a phone call?

No. A manual or push-to-talk transcript becomes a normalized intent. Preview does not persist anything. Creation records a brief. Offline approval stops at approved_offline with no token, provider ID or opening turn. Simulation activates only after the mock session starts. A real activation would require provider evidence and a transport that does not exist here.

### Why separate the laptop from Echo?

A speech engine captures a transcript, an input adapter resolves an intent and the backend owns authorization. The Echo stub shares the parser and has no paired hardware. A future local handler will submit the same request and return only confirmed responses to the speaker. GadgetMuseAdapter remains separate for escalations.

### What has been tested?

Synthetic recognition events exercise the adapter, including permission denial. Real microphone permissions, audio quality and speech synthesis require a manual browser check. The browser may process speech remotely. Whisper, Echo pairing, actual Sarvam and ElevenLabs calls, calendar sync and automatic Muse context sync are unconnected.
