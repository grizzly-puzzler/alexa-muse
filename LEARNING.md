# Learning the bridge

Imagine a receptionist with a notebook. The owner decides who may call, what the receptionist can read out and which requests need approval.

1. **Contacts** records consent and trust. Try the fictional Demo Finch contact. The phone field is optional. Only the owner can inspect numbers and notes.
2. **Context** holds the notebook. A record has owner-only text and a small approved status. Marking a record private blocks it.
3. **Simulator** turns an intent into a brief. A brief is a proposal. Simulation approval starts a mock session and issues a temporary pass. Offline approval records the decision without starting a call.
4. **Tools** use that pass to look up a specific topic or time window. Try marking a demo fact private and starting another simulation. That fact should need confirmation.
5. **Muse** suggests an answer for the harder question. Edit it in Dashboard. Look at the transcript before and after approval. Try another simulation with Force timeout enabled.
6. **Follow-ups** let the owner consider an action later. Approval records a decision locally. It never sends a message, changes a calendar or authorizes a payment.

Read the code in this order: app.js, server.js, bridge.js, context.js, muse.js, providers.js. The end-to-end exercise in bridge.test.js runs in memory. Change a permission in the test, predict the result, and run npm test.

Echo pairing, telephony, live voices, calendar feeds and automatic Muse updates are future integrations. Keep all examples fictional.

## One desk, several ways to ask

Typing, laptop speech and the future Echo adapter all use the parser in input.js. It looks up an enabled contact and asks you to clarify uncertain matches. Try typing “Call Demo Finch about Demo Orbit” on Dashboard. Preview shows what the server would use. Create saves a brief. Approve is a separate decision.

The microphone runs for one command after you press Talk. Browser speech may use the browser vendor’s servers. A future local Whisper engine could provide the same transcript. Speech output reads the returned confirmation when unmuted. Echo pairing, live ElevenLabs calling, calendar sync, automatic Muse context sync and local Whisper remain disconnected.

## One real call, three decisions

Create a brief to save the plan. Approve it to record your decision locally. Only a final owner confirmation can spend credits, either Call now on Home or Place real call in Advanced. It requires the [private Sarvam setup](SARVAM_SETUP.md), a consented destination and an enabled switch. Self-test mode checks that the number is yours.

The server writes a reservation first. It sends one request to Sarvam and saves the receipt. The agent runs on Sarvam using its committed instructions and three small inputs. Live conversations cannot reach local Muse. A receipt cannot tell us whether somebody answered. Analytics can fetch the result without a webhook. Verify in Monitor before using the manual fallback. If the network drops, do not retry. Check the provider first.

## A custom goal and the facts behind it

Type “Call Demo Caller about dinner tomorrow” using a fictional Demo Caller contact. The goal is “dinner tomorrow”. The optional context might say “Dinner is planned for 7 pm.” The local tool facts shown nearby are separate. Enter only facts the contact may hear.

Check the same two lines in preview, on the brief and in the final review. Editing the command invalidates the preview. Once saved, create a fresh brief to change the text. Approval alone never spends credits. The hosted agent must also follow the updated safety instructions in [Sarvam setup](SARVAM_SETUP.md).


## Why does Home need only one confirmation?

The server prepares an ephemeral preview. Consent and a matching self-test number or per-contact trust are required for dispatch. On Call now the server recomputes the approved facts and cost, rejects stale previews, then records the reservation before contacting Sarvam. A single-use confirmation prevents duplicate clicks. Advanced preserves the separate brief and approval steps. Both default to 60 seconds. The hosted agent must enforce its own one-minute limit.

## How does Muse know what to share?

You import a reviewed JSON pack under Advanced → Context. The server compares dates, topics and freshness. Open-ended questions can suggest screened event excerpts or titles from the next seven days for any consented contact. Missing data means Devansh must confirm. The default agent variables are user_name, call_goal and approved_context. An opted-in Home call adds an opaque context_session. The owner sees the exact context before dialling.

## How are results recovered?

The attempt ID enables bounded read-only Analytics checks and a separate interaction transcript lookup. The same record can receive a webhook. A connected call does not mean Devansh accepted a request. Recent calls shows reported duration, outcome_summary, follow_up_needed and commitment_requested when available. Missing evidence stays pending. The HTTP behavior is tested with mocks. Hosted output extraction, actual timing and billing require separate verification.

### Trace a live lookup offline

Run `node --test live.test.js`. Follow the synthetic Home preview into the mocked Instant Outbound payload, then the loopback POST and audit event. Compare a New Year question, an unrelated question and a repeat. Replace the pack or change the contact revision to see why authorization is rechecked. Try comparing the 50, 100 and 500 row timings. The HTTP benchmark includes authentication and the SQLite contact check with a mock audit sink. Neither benchmark predicts public network latency.
