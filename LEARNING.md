# Learning the bridge

Imagine a receptionist with a notebook. The owner decides who may call, what the receptionist can read out and which requests need approval.

1. **Contacts** records consent and audience. Try the fictional Demo Finch contact. The phone field is optional. Only the owner can inspect numbers and notes.
2. **Context** holds the notebook. A record has owner-only text and a small approved status. Marking a record private blocks it even when its audience matches.
3. **Simulator** turns an intent into a brief. A brief is a proposal. Approval starts a timer and issues a temporary pass for one conversation.
4. **Tools** use that pass to look up a specific topic or time window. Try changing a demo contact from close_friend to work, then starting another simulation. The schedule should only show busy and the project should need confirmation.
5. **Muse** suggests an answer for the harder question. Edit it in Dashboard. Look at the transcript before and after approval. Try another simulation with Force timeout enabled.
6. **Follow-ups** let the owner consider an action later. Approval records a decision locally. It never sends a message, changes a calendar or authorizes a payment.

Read the code in this order: app.js, server.js, bridge.js, context.js, muse.js, providers.js. The end-to-end exercise in bridge.test.js runs in memory. Change a permission in the test, predict the result, and run npm test.

Echo pairing, telephony, live voices, calendar feeds and automatic Muse updates are future integrations. Keep all examples fictional.
