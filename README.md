# Muse call desk

A single-owner, local Node 24 app. The Echo intent, calendar fixture, Sarvam turns and speech are simulated as text. No phone, cloud connection or npm install is needed.

## Run

1. Run `npm start` from this directory. Node may print an experimental SQLite warning.
2. Open the complete URL printed in the terminal or double-click `data/open.html` while the server runs. Both contain a random owner credential that rotates on restart. Keep them private. A bare localhost URL cannot authorize a new tab.
3. Choose **Simulator → Plan a conversation**. Leave Demo Finch and Demo Orbit selected. Choose Sarvam or ElevenLabs, prepare and approve the brief, then run the conversation. The calendar, plans and progress queries use signed HTTP requests. Ask Muse, edit the proposal in Dashboard and release it. Return to Simulator and request a deadline follow-up. Review it on Dashboard. Try a second question, rejection or forced timeout. Quick meeting test preserves the original single-lookup flow.
4. Run `npm test` with ports 19438–19440 free. Tests use in-memory databases, synthetic identifiers and injected HTTP responses. No vendor access is needed.

## Laptop Talk and manual check

1. Open the owner link in your laptop browser. The Talk panel is on Dashboard. Use only fictional commands. Speech recognition may send audio to the browser vendor. The app receives no microphone stream and never listens in the background. Typed mode requires no microphone permission. Leave confirmation muted for text-only use.
2. Select **Simulation** for Demo Finch (the seed has no consent for offline approval). Press **Talk**, allow microphone access if prompted and say “Call Demo Finch about Demo Orbit”. One utterance ends capture. Press Stop listening to end early. There is no wake word. Deny permission in a separate trial and type the same words instead.
3. Edit the transcript before choosing **Preview command**. “Prepare a call to Demo Finch about the project update” also works. “Call Dad about tomorrow’s plan” requires a matching enabled contact. Exact names take priority over unique partial and one-character matches. Select a suggested contact when several match. Unknown names require correction. The editable transcript stays in the page. Only the normalized fields are sent to the backend.
4. Verify the name, topic, consent, sharing level, provider, time, estimate, cap and approved facts. Editing a field clears the preview. Uncheck **Mute confirmation** to try browser speech synthesis. Press **Create simulation brief** and test **Stop speaking**. You should hear the server confirmation only after creation. Check the new brief on Dashboard. Select **Approve brief** separately and open Simulator to run the mock conversation.
5. For an offline check use a fictional contact with test consent recorded and select Offline brief. Approve offline. Expect “Approved, but not dialled. Real calling transport is not connected.” Check history for an empty transcript. No call token is issued. If browser speech is unavailable, typing and visual confirmation remain usable.

### Intent contract and state

LaptopVoiceAdapter, ManualInputAdapter and the unpaired EchoVoiceAdapter in input.js normalize a transcript with enabled contacts and settings. They return either clarification choices or an intent with contact ID, topic, language, provider, duration, cap and simulated. BrowserSpeechToText is replaceable. To add local Whisper, implement LocalSpeechToText.recognize() returning a transcript promise and stop(), then inject that engine into LaptopVoiceAdapter. No Whisper model is installed.

The UI first sends an owner-authenticated POST /intents/preview. This creates no record. Its preview signature accompanies /intents/call so stale previews are rejected. Creation returns a brief and confirmation. A simulated brief goes through dialling to active only after MockVoiceProvider.start resolves. Review, completion and expiry retain the existing simulator behavior. A non-simulated brief stops at approved_offline. It cannot authorize tools or accept session callbacks. A future live path must add ready_to_dial and dialling, verify an actual provider session (a queued campaign alone is insufficient), then bind its session ID, activate the call and issue a scoped token. These live transitions are deliberately unavailable.

Provider blueprints keep the AI disclosure first. Only the controlled phrases in providers.js approvedLines can enter mustSay and mustNotSay in agent and session payloads. Examples include “Keep it brief” and “Ask about availability”. Other free-form instructions stay on the owner brief. Routing numbers belong only in a guarded outbound envelope.

## Architecture and trust boundaries

Echo intent → owner brief → approval → signed token → mock voice session → policy-filtered tools → Muse review → transcript and pending work. The server binds only to 127.0.0.1. It serves the existing dashboard and simulator plus Contacts and Context. Storage is SQLite. See [Learning](LEARNING.md) and [Interview](INTERVIEW.md).

**This repository is public. Local storage is plaintext.** The owner link, .env, numbers, notes, exports, transcripts and audit records must stay private. The server checks directory and database permissions on startup. Windows checks look for common broad ACL names and can miss localized groups or inherited grants. Review data/ permissions yourself before storing sensitive information. Protect backups separately. Configure retention from either editor (1–365 days, initial RETENTION_DAYS default 30). Calls, their tasks and audit events are pruned together by creation time at startup, hourly and after retention changes. Contacts and context remain until deleted. Deleting a contact revokes access but does not erase previous transcripts.

The launch fragment becomes the X-Owner credential in tab session storage. Administrative requests require it. A separate HMAC token binds the call, contact, revision, sharing scope and expiry. Contact edits, disabling and deletion invalidate access. Approved facts are revision snapshots. Editing a fact requires a new brief to disclose its new version. A token lasts at most the shorter of the call duration and CALL_TTL_SECONDS. Anyone who obtains a bearer token can use it within its scope. Do not forward the owner link to a model, Echo or telephony service.

### Context and permission policy

- Contacts support family, close_friend, friend, work and public. Select a unique name or preferably a contact ID. Unconsented contacts can be simulated. Actual adapter dispatch additionally requires consent even for a self-test.
- Context records support schedule, plans, deadlines, travel, progress and general. Enter ISO timestamps with a time zone. Start and end are required for a schedule. The demo event is seeded once for the next hour. If it has passed, edit it to fall within the next day.
- Private is the default. Select audiences and explicitly uncheck Private to publish. Names, contact notes, sources, titles and raw details are excluded from tool responses. Only a controlled status vocabulary and permitted time ranges are published. Never put sensitive data into questions or instructions. The simulator accepts free-form local edits. Live previews restrict Gadget questions and spoken answers to a small list of safe phrases.
- Only family and close_friend can receive approved event times and exact-topic plans or progress statuses. Other levels only see busy for eligible events. Unrecognized, stale (30 days), expired, missing or restricted data requires confirmation. No calendar entry does not prove availability. Deadlines, travel and general facts are stored for owner review only.
- Export downloads an array including private fields. Import validates all entries, keeps timestamps, creates fresh revisions and updates matching IDs. Omit id for new rows. Use the export as a schema sample. This is manual JSON exchange, not a live sync.

## Bridge contract

Send JSON POST requests to the printed loopback origin. Owner endpoints use X-Owner. Tool endpoints use Authorization with the Bearer scheme. A future trusted gateway should supply the call ID and token itself, outside model inputs.

| Endpoint | Inputs and behavior |
| --- | --- |
| /intents/call | contact, topic, language, optional instructions, provider (sarvam or elevenlabs), duration in seconds, cap in US cents. Set simulated true explicitly for a demo. Returns a brief without a token. |
| /approve | id, optional review (defaults true and always required outside simulation). Only simulation issues a token after mock session startup. Offline approval returns a status and message. |
| /tool/get_schedule and /tool/check_availability | id, start, end within a 24-hour interval. Looks for an approved overlap. |
| /tool/get_plans and /tool/get_progress | id and topic or project matching the brief |
| /tool/get_contact_context | id. Returns level only. |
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
5. Return only the backend confirmation for Echo to speak after successful creation. Keep approval on Dashboard. No changes to the contact, context, permission, tool or provider layers are needed.

### Provider setup and remaining deployment work

**ENABLE_REAL_CALLS=false. No phone HTTP transport is installed.** The provider classes implement request construction and accept an injected transport for tests. The local process only starts MockVoiceProvider. No environment switch alone will dial.

1. In a separate development account configure the agent greeting, language, duration limit and prompt from providers.js. Map the tool definitions to a restricted HTTPS gateway. Never expose the local dashboard. Allow only scoped tools and verified callbacks. Implement a server-side mapping of bridge_id to token and provider conversation ID.
2. For Sarvam create a voice agent and attach its [API tools](https://docs.sarvam.ai/voice-agents/build/tools/https-tool). Create a dedicated, single-recipient campaign with retries disabled. Configure bridge_id as a variable. Set SARVAM_ORG_ID, SARVAM_WORKSPACE_ID, SARVAM_CAMPAIGN_ID and SARVAM_API_KEY. The adapter builds a [stream cohort](https://docs.sarvam.ai/api-reference/campaigns/cohorts/stream) request. A running campaign can immediately dial queued contacts. The agent object is a configuration blueprint for the dashboard.
3. For ElevenLabs use [agent creation](https://elevenlabs.io/docs/api-reference/agents/create), configure tools and link a test Twilio line. Set ELEVENLABS_AGENT_ID, ELEVENLABS_PHONE_ID and ELEVENLABS_API_KEY for the [outbound request](https://elevenlabs.io/docs/api-reference/integrations/twilio/outbound-call).
4. Register [Sarvam callbacks](https://docs.sarvam.ai/voice-agents/settings/webhooks) and [ElevenLabs callbacks](https://elevenlabs.io/docs/eleven-api/resources/webhooks) through the gateway. Set SARVAM_WEBHOOK_SECRET and ELEVENLABS_WEBHOOK_SECRET. Preserve exact JSON and signature headers to /webhooks/sarvam or /webhooks/elevenlabs. Verify timestamp units, digest encoding and transcript fields against actual signed fixtures before forwarding. The local hooks assume seconds and hex HMAC, reject stale signatures and deduplicate identical payloads. Persist provider IDs before processing events.
5. Estimate all-in rates with SARVAM_CENTS_PER_MINUTE and ELEVENLABS_CENTS_PER_MINUTE. The mock fallback is 10 US cents per started minute for either provider, purely illustrative. Cap is at most 100 cents and 300 seconds. [Sarvam](https://docs.sarvam.ai/voice-agents/overview) quotes a starting INR minute rate. [ElevenLabs](https://elevenlabs.io/pricing/agents) uses bundled minutes and overages with separate model and telephony charges. Convert comparable all-in costs before setting rates. Estimates cannot enforce a carrier invoice.
6. Before live use implement a reviewed, idempotent server transport with provider-side cost and hangup limits. Configure SELF_TEST_NUMBER privately, record consent and validate the owner’s own number. Only then consider ENABLE_REAL_CALLS=true with selfTest true and a fresh approval. The guard blocks all other recipients. Broader calling needs a separate implementation and policy review.

Echo pairing, real Sarvam and ElevenLabs calls, calendar sync and automatic Muse context sync and local Whisper remain unconnected.
