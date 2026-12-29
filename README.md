# Muse call desk

A single-owner Node 24 app with a local simulator, laptop speech and optional [Sarvam Instant Outbound setup](SARVAM_SETUP.md). Real calling defaults off. No npm install is needed.

## Run

1. Run `npm start` from this directory. Node may print an experimental SQLite warning.
2. Open the complete URL printed in the terminal or double-click `data/open.html` while the server runs. Both contain a random owner credential that rotates on restart. Keep them private. A bare localhost URL cannot authorize a new tab.
3. Choose **Advanced → Simulator → Plan a conversation**. Leave Demo Finch and Demo Orbit selected. Choose Sarvam or ElevenLabs, prepare and approve the brief, then run the conversation. The calendar, plans and progress queries use signed HTTP requests. Ask Muse, edit the proposal in Dashboard and release it. Return to Simulator and request a deadline follow-up. Review it on Dashboard. Try a second question, rejection or forced timeout. Quick meeting test preserves the original single-lookup flow.
4. Run `npm test` with ports 19438–19441 free. Tests use isolated in-memory and temporary databases, synthetic identifiers and injected HTTP responses. No vendor access is needed.

## Everyday calling

Open Home and say or type “Call Mom about dinner tomorrow”. Names must resolve to one enabled contact. Pick a contact if there are several. Preview has no calling side effect. Review the masked number, language, goal, exact text, mode, duration and maximum estimated INR cost. Edit the context to invalidate the preview. The **Call now** button is the only paid action on Home. Only the latest preview is valid, for 60 seconds. Configuration, price, consent, contact revision and approved context are rechecked before the server records a single SQLite reservation and sends one POST. The local reservation is atomic. A network request cannot be rolled back.

Calls default to 60 seconds. Set Max call length to one minute in Sarvam and commit the new version before calling. The backend cannot hang up an external session. Home always caps requests at 60 seconds or a shorter configured maximum. Advanced requires an explicit MAX_CALL_DURATION_SECONDS increase for longer real briefs. Trust is off by default per contact. In self-test mode only the exact consented owner number is eligible. Outside self-test, enable trust individually in Advanced → Contacts. All existing rate, consent and duplicate limits still apply.

Recent calls reports connection success, not agreement. Analytics GET requests start after five seconds, double to 30 seconds and stop after three minutes. Unresolved calls stay locked with Outcome unknown. Refresh reads Analytics without dialling. Webhook and polling results merge by attempt and interaction. Review provider output for mistakes. A missing summary remains pending. Without an attempt ID, check Monitor and mark the outcome in Advanced. See [setup](SARVAM_SETUP.md) for output variables. Historical calls missing a transcript may be refreshed if the same workspace and agent are accessible. Expand Analytics in Recent calls to see the last check, attempt and interaction lookup, message count and safe errors. Advanced shows configuration presence, pack freshness, the latest attempt and a read-only Refresh Analytics button for each retained receipt.

## Importing a Muse context pack

Use Advanced → Context → Muse context pack. Export creates a private JSON copy. Import replaces the pack in one transaction after validation and preserves original library facts. Use [the fictional example](context-pack.example.json). Its dates are intentionally stale. Ask Muse to generate an items array from owner-approved sources with type (schedule, plan, progress, preference or fact), title, details, updated_at, expires_at or freshness_hours and source (Muse, manual, calendar or other). Use ISO timestamps including offsets, and start/end for scheduled entries. Review it locally and reimport when plans change. Never commit your actual pack.

Any consented contact can receive suggestions from any fresh, relevant pack item. Legacy `sharing_level` and contact `level` values are ignored and omitted from exports. Before importing an older file, set `"private": true` on anything that should stay local, including entries previously marked private only through a level. Keep credentials, codes, payment information, health data, precise locations and private messages out of the pack. Automated screening is a safeguard and can miss sensitive wording.

Include a short `share_text` (up to 160 characters) for each item, including schedules. A screened title is the fallback. Raw details stay local. Reimport the original JSON to restore schedule excerpts discarded by older versions. Check the saved count, import time, dates and freshness under Advanced → Context. Open-ended questions can suggest upcoming events over the next seven days. Preview shows matched titles separately from the exact text to send (up to 500 characters). Review and edit this text before every call. Editing requires another preview. Only the exact approved context, contact name and goal enter the agent variables. Home interprets today, tomorrow, tonight, next week, ISO dates, English month/day and clock times in the server’s local timezone. Absence of a matching event does not establish availability. Review the warning and update time, and verify every suggestion before calling. Automatic Muse and calendar synchronization are still unconnected.

## Laptop Talk and manual check

1. Open the owner link in your laptop browser. Use Advanced for this detailed walkthrough. Use only fictional commands. Speech recognition may send audio to the browser vendor. The app receives no microphone stream and never listens in the background. Typed mode requires no microphone permission. Leave confirmation muted for text-only use.
2. Select **Simulation** for Demo Finch (the seed has no consent for offline approval). Press **Talk**, allow microphone access if prompted and say “Call Demo Finch about Demo Orbit”. One utterance ends capture. Press Stop listening to end early. There is no wake word. Deny permission in a separate trial and type the same words instead.
3. Edit the transcript before choosing **Preview command**. “Prepare a call to Demo Finch about the project update” also works. “Call Dad about tomorrow’s plan” requires a matching enabled contact. Exact names take priority over unique partial and one-character matches. Select a suggested contact when several match. Unknown names require correction. The editable transcript stays in the page. Only the normalized fields are sent to the backend.
4. Verify the name, topic, consent, provider, time, estimate, cap and approved facts. Editing a field clears the preview. Uncheck **Mute confirmation** to try browser speech synthesis. Press **Create simulation brief** and test **Stop speaking**. You should hear the server confirmation only after creation. Check the new brief on Dashboard. Select **Approve brief** separately and open Simulator to run the mock conversation.
5. For an offline check use a fictional contact with test consent recorded and select Offline brief. Approve offline. Expect “Approved, but not dialled. Real calling transport is not connected.” Check history for an empty transcript. No call token is issued. If browser speech is unavailable, typing and visual confirmation remain usable.

### Intent contract and state

LaptopVoiceAdapter, ManualInputAdapter and the unpaired EchoVoiceAdapter in input.js normalize a transcript with enabled contacts and settings. They return either clarification choices or an intent with contact ID, topic, language, provider, duration, cap and simulated. BrowserSpeechToText is replaceable. To add local Whisper, implement LocalSpeechToText.recognize() returning a transcript promise and stop(), then inject that engine into LaptopVoiceAdapter. No Whisper model is installed.

The UI first sends an owner-authenticated POST /intents/preview. This creates no record. Its preview signature accompanies /intents/call so stale previews are rejected. Creation returns a brief and confirmation. A simulated brief goes through dialling to active only after MockVoiceProvider.start resolves. Review, completion and expiry retain the existing simulator behavior. Approval of a non-simulated brief stops at approved_offline. Sarvam requires a separate review and final paid confirmation. No live tool token is issued.

Provider blueprints keep the AI disclosure first. Only the controlled phrases in providers.js approvedLines can enter mustSay and mustNotSay in agent and session payloads. Examples include “Keep it brief” and “Ask about availability”. Other free-form instructions stay on the owner brief. Routing numbers belong only in a guarded outbound envelope.

## Architecture and trust boundaries

Echo intent → owner brief → approval → signed token → mock voice session → policy-filtered tools → Muse review → transcript and pending work. The server binds only to 127.0.0.1. It serves the existing dashboard and simulator plus Contacts and Context. Storage is SQLite. See [Learning](LEARNING.md) and [Interview](INTERVIEW.md).

**This repository is public. Local storage is plaintext.** The owner link, .env, numbers, notes, exports, transcripts and audit records must stay private. The server checks directory and database permissions on startup. Windows checks look for common broad ACL names and can miss localized groups or inherited grants. Review data/ permissions yourself before storing sensitive information. Protect backups separately. Configure retention from either editor (1–365 days, initial RETENTION_DAYS default 30). Calls, their tasks and audit events are pruned together by creation time (or real submission time if later) at startup, hourly and after retention changes. Unresolved real attempts are retained until reconciled to preserve the call lock. Contacts and context remain until deleted. Deleting a contact revokes access but does not erase previous transcripts.

The launch fragment becomes the X-Owner credential in tab session storage. Administrative requests require it. A separate HMAC token binds the call, contact, revision, permissions and expiry. Contact edits, disabling and deletion invalidate access. Approved facts are revision snapshots. Editing a fact requires a new brief to disclose its new version. A token lasts at most the shorter of the call duration and CALL_TTL_SECONDS. Anyone who obtains a bearer token can use it within its scope. Do not forward the owner link to a model, Echo or telephony service.

### Context and permission policy

- Select a unique name or preferably a contact ID. Unconsented contacts can be simulated. Actual adapter dispatch additionally requires consent even for a self-test.
- Context records support schedule, plans, deadlines, travel, progress and general. Enter ISO timestamps with a time zone. Start and end are required for a schedule. The demo event is seeded once for the next hour. If it has passed, edit it to fall within the next day.
- Private is the default. Explicitly uncheck Private to publish. Names, contact notes, sources, titles and raw details are excluded from tool responses. Only a controlled status vocabulary and permitted time ranges are published. Never put sensitive data into questions or instructions. The simulator accepts free-form local edits. Live previews restrict Gadget questions and spoken answers to a small list of safe phrases.
- Approved event times and exact-topic plans or progress statuses are available for the approved call. Unrecognized, stale (30 days), expired, missing or restricted data requires confirmation. No calendar entry does not prove availability. Deadlines, travel and general facts are stored for owner review only.
- Export downloads an array including private fields. Import validates all entries, keeps timestamps, creates fresh revisions and updates matching IDs. Omit id for new rows. Use the export as a schema sample. This is manual JSON exchange, not a live sync.

## Bridge contract

Send JSON POST requests to the printed loopback origin. Owner endpoints use X-Owner. Tool endpoints use Authorization with the Bearer scheme. A future trusted gateway should supply the call ID and token itself, outside model inputs.

| Endpoint | Inputs and behavior |
| --- | --- |
| /intents/call | contact, topic, language, optional instructions, provider (sarvam or elevenlabs), duration in seconds, cap in US cents. Set simulated true explicitly for a demo. Returns a brief without a token. |
| /approve | id, optional review (defaults true and always required outside simulation). Only simulation issues a token after mock session startup. Offline approval returns a status and message. |
| /tool/get_schedule and /tool/check_availability | id, start, end within a 24-hour interval. Looks for an approved overlap. |
| /tool/get_plans and /tool/get_progress | id and topic or project matching the brief |
| /tool/get_contact_context | id. Returns the consent flag only. |
| /tool/create_pending_followup | id, action, details. Records a proposal only. |
| /tool/ask_muse and /tool/result | id and question after a lookup, then poll with id. Only use a completed answer once per round. Up to five escalations and 60 tool requests per rolling minute. |
| /state and /decide | Owner queue and review. Submit id, round, action (approve or reject) and edited answer for approvals. |
| /task | id, task and decision (approved or rejected). Local decision only. |
| /library, /contact, /fact, /import, /retention | Owner data management. Use remove true with id to delete a record. |
| /intent and /tool/lookup | Original simulation-only meeting fixture. No access to the contact library. |

## Configuration

Copy .env.example to .env locally. Restart after edits. PORT defaults to 4317. CALL_SIGNING_KEY defaults to random bytes per restart. For stable tokens generate a private random key locally with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. CALL_TTL_SECONDS defaults to 900. MUSE_TIMEOUT_SECONDS defaults to 6. On timeout or adapter failure the server creates a follow-up. A pending review expires with the call.

### Echo and Gadget later

1. Pair the intended account and device in the vendor SDK and keep its login in the SDK store. Verify the actual CLI with `musegadget send-user-msg --help`. No paired CLI was available for verification.
2. **Privacy warning — process arguments can be inspected locally.** Leave GADGET_ALLOW_ARGV=false. If the SDK supports stdin, implement that transport in muse.js before use. The fallback assumes `musegadget send-user-msg --wait <JSON-message>` and plain text stdout. It sends only a preset question. Only opt into argv after validating the syntax, recipient and exposure with synthetic data.
3. Set MUSEGADGET_BIN, GADGET_PAIRED=true and MUSE_ADAPTER=gadget when ready. Simulations always use mock Muse. EchoVoiceAdapter.listen() is intentionally unconnected.
4. Map Echo speech or structured slots to the same command and normalize with EchoVoiceAdapter. Resolve ambiguity before submitting. Send the normalized intent through an authenticated local handler to /intents/preview and /intents/call. Keep the dashboard on loopback and the owner credential inside the handler, outside Echo, Gadget and model inputs.
5. Return only the backend confirmation for Echo to speak after successful creation. Keep approval in Advanced. No changes to the contact, context, permission, tool or provider layers are needed.

### Sarvam Instant Outbound

Follow [SARVAM_SETUP.md](SARVAM_SETUP.md) before configuring a paid call. The working simulator, Echo stub, Gadget adapter and ElevenLabs offline blueprints are independent. The existing campaign adapter remains an offline fixture. REAL_CALLING_ENABLED=false disables Instant Outbound. SELF_TEST_ONLY defaults true. Keep legacy ENABLE_REAL_CALLS disabled. No API key or local credential belongs in Git or chat.

- Advanced shows configuration presence and mode. The owner can use the laptop’s Offline brief option for a consented contact. Creating or approving never submits. Owner POST /real/review with id returns a masked confirmation and a one-use nonce for 60 seconds. POST /real/place additionally requires that nonce and confirm=true. The server repeats consent, destination, context, provider and limit checks. Use one local server process per database.
- The Advanced brief budget is an illustrative US-cent check. Real review calculates an independent INR estimate per started minute. Set the actual hangup limit in Sarvam. No live billing or hangup API is connected.
- Instant Outbound receives three agent variables by default. They are user_name, call_goal and approved_context. Only names belong in display-name fields. Contact notes, raw library records, the full schedule and local instructions stay out of those variables. Routing numbers are separate envelope fields.
- Talk, typing, manual briefs and the future Echo adapter support custom topics. Try “Call Demo Caller about dinner tomorrow”. POST /intents/preview and /intents/call accept topic (or call_goal) and optional approved_context. Use the preview signature when creating a brief. The UI shows normalized text before creation, at approval and at final review. Only use facts permitted for this contact.
- Goals must be 3–160 characters. Approved context for this call is limited to 500 characters. Both use one line, normalized Unicode and spaces. The default is “No details confirmed. Ask Devansh.” When the field is omitted for a preset, a permitted controlled status may be suggested instead. It must still be visible in the brief and remain permitted when reviewed and submitted.
- The server rejects unsafe requests, links, addresses, control characters and potential secrets including long or separated digits. Screening is conservative and cannot recognize every paraphrase or language. Review the displayed text yourself. Update the hosted [agent instructions](SARVAM_SETUP.md) before enabling real calls.
- Changing either field requires a fresh brief, approval and review. Recreate briefs from before this update if you intend to dial. The server checks both fields again before submission. Sarvam interaction IDs allow slash-separated segments of letters, digits, hyphens and underscores, up to 160 characters total.
- Before network I/O, SQLite records a reservation. The limit counts submissions including failures over a rolling 24 hours. One dialling, awaiting_outcome or outcome_unknown record blocks further submissions. A timeout, ambiguous response or interrupted dispatch has no automatic retry. The attempt ID is a receipt, not evidence that the call connected. Verify in Sarvam before using POST /real/outcome with id, status and ended=true. Unknown manual outcomes release the lock only after owner confirmation.
- Optional POST /webhooks/sarvam/:secret accepts final outcomes for known attempts. The callback path credential, dashboard access and older signed campaign webhook are distinct. An HTTPS relay is required and has not been deployed. Transcript, status, duration, interaction ID, failure details and final variables are plaintext local data. Keep relay logs private.

### Optional live context

Home → Allow live lookups adds an optional fourth input, `context_session`, only for an eligible, explicitly confirmed Home call. With real calling disabled you can review eligible excerpts without generating a session or opening a tunnel. The exact initial context and additional excerpts are shown separately. Leave the box clear if any excerpt is unsuitable. Advanced → Live context shows local configuration, index state and recent matches. A configured URL does not prove public reachability.

Run `node --test live.test.js` to exercise the endpoint with synthetic data on loopback. No cloud, telephony, model or database service is required. See [Sarvam and tunnel setup](SARVAM_SETUP.md#optional-live-context) before enabling the feature. Default retrieval uses local dates and keywords. Optional Ollama accepts only local requests from this integration.

### Still unconnected

No real call or public webhook delivery was tested during development. Verify your committed agent, workspace IDs, language overrides, provider duration and actual billing with your own controlled self-test. Echo pairing, local Whisper, ElevenLabs live transport, real-time Muse escalation, calendar sync, automatic Muse context sync and public webhook hosting are unconnected.
