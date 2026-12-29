# Muse call desk

A single-owner, local Node 24 app. The Echo intent, calendar fixture, Sarvam turns and speech are simulated as text. No phone, cloud connection or npm install is needed.

## Run

1. Run `npm start` from this directory. Node may print an experimental SQLite warning.
2. Open the complete URL printed in the terminal or double-click `data/open.html` while the server runs. Both contain a random owner credential that rotates on restart. Keep them private. A bare localhost URL cannot authorize a new tab.
3. Select **Simulator**, generate the brief, check contact permissions, approve the call and look up the meeting. Ask Muse the rescheduling question. Open **Dashboard** in the same tab to edit and release the reply or reject it. Return to **Simulator** to see the transcript and summary. Expand the audit log to inspect what was shared.
4. Try **New simulation** with a timeout (one second in this scenario), or disable sharing the time. Rejection, timeout and adapter failure each produce a safe reply and a follow-up. Human approval remains pending until decision or call expiry.
5. Run `npm test` for isolated tests on port 19438 with an in-memory database.

## Configuration

Copy `.env.example` to `.env` to override defaults. Restart after changes. Keep runtime files outside source control.

| Variable | Meaning |
| --- | --- |
| PORT | Loopback port, default 4317 |
| CALL_SIGNING_KEY | Optional high-entropy signing key. Generate with `node -p "require('node:crypto').randomBytes(32).toString('hex')"` and store privately. Empty generates a fresh key per process, invalidating outstanding tokens after restart. |
| CALL_TTL_SECONDS | Approved call lifetime, default 900, maximum 86400 |
| MUSE_TIMEOUT_SECONDS | Adapter deadline in seconds, default 6, maximum 60 |
| MUSE_ADAPTER | mock or gadget. Simulator always forces mock. |
| GADGET_PAIRED | Leave false until verified pairing |
| MUSEGADGET_BIN | Executable name or full path to a directly executable SDK CLI |

## Connect Gadget later

Install the vendor SDK and pair the intended Echo/Gadget account using its setup flow. Keep SDK credentials in its credential store. Inspect `musegadget send-user-msg --help` locally. The stub in `muse.js` assumes `musegadget send-user-msg --wait <JSON-message>` with a single positional argument and plain answer text on stdout. Verify argument order, recipient selection and response parsing with synthetic data before enabling it. Adjust the stub if the paired version returns a structured envelope or diagnostics. The CLI receives the question and permitted context in process arguments, which may be visible to local processes.

Set MUSE_ADAPTER=gadget, GADGET_PAIRED=true and MUSEGADGET_BIN as needed, then restart. Use a trusted local bridge with simulated=false to exercise the configured adapter. The SDK contract and hardware have not been tested. The bridge must separately handle Echo, Sarvam audio, telephony, a real calendar and actual delivery receipts.

## Local API

POST JSON with Content-Type application/json to http://127.0.0.1:4317. Owner operations require X-Owner with the private launch fragment (without #). Never give that credential to a model or phone client.

- Owner POST /intent with {contact, intent, meeting, simulated:false} creates a brief and returns {id}. Use a trusted meeting value. Omit simulated for mock mode.
- After human confirmation, owner POST /approve with {id, shareTime:true, review:true} issues {token}. Time sharing defaults off. Review defaults on. The call permits sending the question to Muse. Only turn review off for trusted scenarios.
- Supply only Authorization: Bearer <token> to /tool/* routes. POST /tool/lookup with {id} returns the allowed meetingTime or an empty object. POST /tool/ask_muse with {id, question} after lookup when the backend cannot resolve the question. The server constructs context and permissions from the call. One escalation per call.
- During review, poll /tool/result with {id}. Speak the returned answer only once when status is complete. No proposed text is exposed to tools. The dashboard uses /state and /decide with {id, action:"approve", answer} or {id, action:"reject"}. Stop polling on expiry or HTTP 403.
- SQLite in data/muse.sqlite stores transcripts, questions, drafts, approval events, disclosed facts and follow-ups in plaintext. Restrict local file access and manage retention before using actual contact data. Audit records indicate release to the simulated transcript, not verified audio playback. Free text can contain private information. Only send questions appropriate for the contact. Keep this development server on loopback.
