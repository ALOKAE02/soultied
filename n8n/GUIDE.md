# Build the Soultied n8n machine, step by step

This follows `Soultied_n8n_Workflow_Spec.pdf` and wires it to the frontend in this repo.
Every Code node's logic is already written and tested in `n8n/code/`. Paste each file into the node named in its first comment.
Run `node n8n/code/test_harness.mjs` any time you edit one; it plays a whole couple's life through them.

**What you'll have at the end**

```
frontend (localhost:5173) ──POST──► W0 Event intake ──► places / events_log (Google Sheets)
                                        │
                                        ├─ place_created  ─► W4 Invite composer ─┐
                                        ├─ partner_joined ─► W6 Welcome + W7 plan ┤
                                        ├─ letter_opened  ─► W6b Trial unlock     ├─► Deliver = S1 brand check → S2 consent → S5 send
                                        ├─ limit_reached  ─► W9 Limit → offer     │                                   (Resend + Telegram copy)
                                        └─ went_quiet     ─► W12 Win-back         ┘
Scheduler (every 30 s in the demo) ─► W5 seat clock 6/24/48/72 h + flush messages held for quiet hours
Daily 6 PM IST ─► W8 quiet-week watcher         Monday 9 AM ─► W15 scoreboard + memo
Telegram Trigger ─► W14 approvals (Approve / Reject / Edit)      Error Trigger ─► W16 alerts
```

> **Time budget.** Part A (setup) ~45 min. W0 + Deliver + S5 ~1.5 h. W4/W5/W6/W7 ~1.5 h. W9, W14, W1, W15 ~1.5 h.
> If you're short on time, build in the order below and stop after Part E: that already covers the demo video's
> first four minutes (Seat is the deep build).

---

## Part A · Setup

### A1. Accounts and keys (all free tiers)

| What | Where | You need |
|---|---|---|
| Gemini API key | aistudio.google.com → Get API key | the key |
| Resend | resend.com → API Keys | an API key. In test mode Resend only sends **to the email you signed up with**: use that as `TEST_INBOX` |
| Telegram bot | Telegram → @BotFather → `/newbot` | bot token |
| Your Telegram chat id + user id | send any message to your bot, then open `https://api.telegram.org/bot<TOKEN>/getUpdates` | `message.chat.id` and `message.from.id` (for a private chat they're the same number) |
| Google account | nothing to set up: on n8n Cloud the Google Sheets credential is a one-click "Sign in with Google" | the Google account that owns the Sheet |

### A2. Start n8n Cloud

1. Go to **n8n.io → Get started / Start free trial** and sign up. The trial is 14 days, which covers the 2 Dec deadline and the 12 Dec finale.
2. Pick a workspace name, for example `soultied-case`. Your n8n lives at `https://soultied-case.app.n8n.cloud` and every
   webhook at `https://soultied-case.app.n8n.cloud/webhook/<path>`. It's public HTTPS already, so Telegram works without any tunnel.
3. Set the instance's timezone to **Asia/Kolkata** (Admin panel / Settings → Timezone). Schedules like "Monday 9 AM" use it.

**Settings.** Cloud blocks `$env`, so every Code-node file in `n8n/code/` starts with the same settings block:

```js
const ENV = { DRY_RUN: 'true', DRY_RUN_EMAIL: 'true', TEST_INBOX: 'you@example.com', CLOCK_SPEED: '720', QUIET_HOURS_OFF: 'true',
  SITE_URL: 'http://localhost:5173', RESEND_FROM: 'Soultied <onboarding@resend.dev>', TELEGRAM_APPROVERS: '' };
```

Before pasting any file into n8n, do one find-and-replace across `n8n/code/` (VS Code: Ctrl+Shift+H):
`you@example.com` → your Resend sign-up email, and `TELEGRAM_APPROVERS: ''` → `TELEGRAM_APPROVERS: '<your Telegram user id>'`.
If your plan shows **Overview → Variables**, you can instead create Variables with these names. They win over the
block, so you can flip `DRY_RUN` or `CLOCK_SPEED` in one place without re-pasting nodes.

| Setting | Meaning |
|---|---|
| `DRY_RUN=true` | every email goes to `TEST_INBOX` with a "would go to …" banner, plus a copy in Telegram |
| `DRY_RUN_EMAIL=false` | in dry run, skip Resend entirely (Telegram + outbox only). Use it when you send many mock couples: Resend's free tier is 100 emails a day |
| `CLOCK_SPEED=720` | demo clock: 6 h passes in 30 s, 24 h in 2 min, 72 h in 6 min. Use `1` for real time |
| `QUIET_HOURS_OFF=true` | lets you record at night. Turn it **off** for one take to show quiet hours deferring a message |

In ordinary nodes (HTTP Request, Telegram) type values in directly: the Gemini model name (e.g. `gemini-flash-lite-latest`) and your Telegram chat id.

> **Watch the execution quota.** Cloud plans count executions. A scheduler every 30 seconds is 2,880 executions a day,
> so keep W5 **inactive** except while you rehearse and record, and send mock couples in batches of 5–10.
> For the run sheet: after the trial, Cloud Starter is roughly ₹2,000–2,500 a month, which still fits under the ₹4,000 cap
> alongside Gemini. A ₹500–800 VPS running self-hosted n8n is the cheaper option at 10×.

### A4. The Google Sheet

1. Create a spreadsheet called **Soultied machine**. Keep it in the same Google account you sign in with in A5.
2. Make six tabs named exactly: `places`, `events_log`, `outbox`, `vault`, `find_inbox`, `calendar`.
3. For each tab, open the matching file in `n8n/sheets/` and paste its first line into row 1 (File → Import → Upload → *Replace current sheet* also works).
4. Import `n8n/sheets/vault.csv` into `vault` (72 mock codes: `PT-` 2-week Plus, `HW-` housewarming price, `BN-` bonus night, `TR-` partner treats). These prefixes are what the frontend's **Us → Have a code?** box accepts.
5. Import `find_inbox_sample.csv` into `find_inbox` for W1 (three public-style posts, one of them a "do not reply" case).

### A5. Credentials in n8n (Overview → Credentials → Create)

| Name to give it | Type | Fields |
|---|---|---|
| `Sheets` | Google Sheets OAuth2 API | click **Sign in with Google** and allow access |
| `Soultied secret` | **Header Auth** | Name `X-Soultied-Secret`, Value `change-me-cosy-secret` (match the Demo drawer) |
| `Gemini key` | **Header Auth** | Name `x-goog-api-key`, Value your Gemini key |
| `Resend key` | **Header Auth** | Name `Authorization`, Value `Bearer re_…` |
| `Soultied bot` | Telegram API | the bot token |

Keys live only in credentials, never inside nodes, so an exported workflow is safe to share.

### A6. Run the frontend

```powershell
cd C:\Users\ashok\OneDrive\Documents\GitHub\Soultied; python -m http.server 5173
```

Open http://localhost:5173 → **⚙ Demo** (bottom right) and set:
- n8n event webhook: `https://<workspace>.app.n8n.cloud/webhook/soultied/events`
- Delete webhook: `https://<workspace>.app.n8n.cloud/webhook/soultied/delete`
- Secret value: the same as the `Soultied secret` credential. Then **Save settings**.

While building, you can use the editor's test URL (`/webhook-test/…`) and press **Listen for test event**. Once a workflow is active (published), use the production URL above.

---

## Part B · The Deliver sub-workflow (S1 → S2 → S5)

Every message in the machine goes through one sub-workflow, so the four rules can't be skipped by accident.
Build **S5** first, then **S4**, then **Deliver**.

### B1. S5 · Send

New workflow **S5 Send**. Nodes, left to right:

1. **When Executed by Another Workflow** (older versions: *Execute Workflow Trigger*). Input data mode: *Accept all data*.
2. **Google Sheets** "Find sent": *Get Row(s)*, sheet `outbox`, filters `msg_id` = `{{ [$json.place_id, $json.workflow, $json.step, $json.who].join(':') }}` and `status` = `sent`. Settings → **Always Output Data: on**.
3. **IF** "Not sent yet": `{{ $json.msg_id }}` *is empty*. False branch: stop (idempotent: an outbox row is sent once).
4. **Code** "Recipient" (true branch of 3): `return { json: $('When Executed by Another Workflow').item.json };`. This puts the recipient item back as `$json`, because the Sheets lookup replaced it.
   Then **Code** "Prepare send": paste `s5_prepare.js`.
5. **IF** "Email on?": `{{ $json.send_email }}` is true.
6. **HTTP Request** "Resend": POST `https://api.resend.com/emails`, Authentication: *Generic → Header Auth → Resend key*, Send Body: JSON, *Using JSON*: `{{ JSON.stringify($json.resend_body) }}`. Settings → On Error: *Continue (using error output)*, error output → node 9.
7. **Code** "Outbox row": `return { json: $('Prepare send').item.json.outbox_row };`
8. **Google Sheets** "Log sent": *Append Row* to `outbox`, Mapping: *Map Each Column Automatically*.
9. **Telegram** "Copy to Telegram" (from 7, and from 5's false branch through node 7): Send Message, Chat ID = your chat id, Text `{{ $('Prepare send').item.json.telegram_text }}`. Put an **IF** `{{ $('Prepare send').item.json.copy_to_telegram }}` in front so production doesn't copy every email to you.

### B2. S4 · Offer and code vault

New workflow **S4 Vault**. Input: `{ place_id, code_type }`.

1. **When Executed by Another Workflow**.
2. **Google Sheets** "Free code": *Get Row(s)* from `vault`, filters `type` = `{{ $json.code_type }}` AND `status` = `free`. Options → *Return only First Matching Row*: on.
3. **Google Sheets** "Reserve": *Update Row* in `vault`, column to match `code`, values: `code` = `{{ $json.code }}`, `status` = `reserved`, `place_id` = `{{ $('When Executed by Another Workflow').item.json.place_id }}`, `issued_at` = `{{ $now.toISO() }}`.
4. **Code**: `return { json: { code: $('Free code').item.json.code, type: $('Free code').item.json.type } };`

Eligibility ("one per place, ever") is enforced by the callers' `offer_flags`, written before S4 runs. In the callers,
after Deliver succeeds, an *Update Row* sets the code's `status` to `issued`. Reserve, then issue, so two overlapping
runs can't hand one code to two couples.

### B3. Deliver (S1 brand check → S2 consent gate → S5)

New workflow **Deliver**. Input: `{ place, audience, type, message }`.

1. **When Executed by Another Workflow** (Accept all data).
2. **Code** "Hard rules": `s1_hard_rules.js`.
3. **HTTP Request** "Gemini critic": POST `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent`, Auth *Header Auth → Gemini key*, body JSON `{{ JSON.stringify($json.gemini_body) }}`. Settings → **On Error: Continue** (a failed call becomes a failed check, never a pass).
4. **Code** "Decide": `s1_decide.js`.
5. **IF** "Brand ok?": `{{ $json.brand_check }}` equals `pass`.
   - **False** → **HTTP Request** "Gemini redraft" (same as 3 but body `{{ JSON.stringify($json.redraft_body) }}`) → **Code** "Take redraft" (`take_redraft.js`) → **Code** "Hard rules 2" (`s1_hard_rules.js`) → **HTTP** "Gemini critic 2" → **Code** "Decide 2" (`s1_decide.js` with `HARD_RULES_NODE = 'Hard rules 2'`) → **IF** "Brand ok 2?"
     - still failing → **Google Sheets** append to `outbox`: `msg_id` `{{ $json.message.place_id }}:{{ $json.message.workflow }}:{{ $json.message.step }}:needs_person`, `status` `needs_person`, `draft` `{{ $json.message.text }}`, `reason` `{{ $json.reasons.join('; ') }}`, `payload_json` `{{ JSON.stringify($json) }}`; then **Telegram** with the W14 buttons (see E2) so a person decides. Stop.
     - passing → continue at 6.
6. **Code** "Consent gate": `s2_consent_gate.js` (one item per recipient).
7. **Switch** "Decision" on `{{ $json.decision }}`:
   - `skip` → **Google Sheets** append `outbox`: `msg_id` `{{ $json.place_id }}:{{ $json.workflow }}:{{ $json.step }}:{{ $json.who }}`, `status` `skipped`, `reason` `{{ $json.reason }}`. (This is your `skipped_no_consent` evidence for the video.)
   - `send_at` → append `outbox` with `status` `scheduled`, `send_at` `{{ $json.send_at }}`, `payload_json` `{{ JSON.stringify($json) }}`. W5's scheduler sends it later.
   - `send_now` → **Execute Workflow** "S5" (Source: Database → S5 Send; *Wait for sub-workflow completion* on).

Callers use **Execute Workflow → Deliver** with *Mode: Run once for each item*.

---

## Part C · W0 Event intake (build first, it's the heart)

New workflow **W0 Event intake**.

1. **Webhook**: HTTP Method `POST`, Path `soultied/events`, Authentication **Header Auth → Soultied secret**,
   Respond: **Using 'Respond to Webhook' Node**. Options → **Allowed Origins (CORS)**: `http://localhost:5173` (comma-separate your deployed site's origin too).
2. **Code** "Validate": `w0_validate.js`.
3. **IF** "Valid?": `{{ $json.valid }}` is true.
   False → **Respond to Webhook**: Respond With JSON, code **400**, body `{{ { ok: false, errors: $json.errors } }}`.
4. **Google Sheets** "Find duplicate": *Get Row(s)* in `events_log`, filter `dedupe_key` = `{{ $json.dedupe_key }}`. **Always Output Data: on**.
5. **IF** "New?": `{{ $json.dedupe_key }}` *is empty*.
   False → **Respond to Webhook** 200, body `{{ { ok: true, duplicate: true } }}`.
6. **Google Sheets** "Log event": *Append Row* to `events_log`, map each column manually from `{{ $('Validate').item.json.<column> }}` (dedupe_key, event, at, place_id, user_id, raw_json).
7. **Google Sheets** "Get place": *Get Row(s)* in `places`, filter `place_id` = `{{ $('Validate').item.json.place_id }}`. **Always Output Data: on**.
8. **Code** "Merge state": `w0_merge_state.js`.
9. **Google Sheets** "Save place": *Append or Update Row* in `places`, Column to match on **place_id**, Mapping *Map Each Column Automatically*.
10. **Respond to Webhook**: 200, body `{{ { ok: true, duplicate: false, status: $json.status } }}`. The workflow keeps running after it answers.
11. **Code** "Route payload": `return { json: { event: $('Validate').item.json, place: $('Merge state').item.json } };`
12. **Switch** "Route" on `{{ $json.event.event }}`, one output each for `place_created`, `partner_joined`, `letter_opened`, `limit_reached`, `went_quiet`.
    Each goes to an **Execute Workflow** node (W4, W6, W6b, W9, W12) with **Wait for sub-workflow completion: off**, so the webhook stays fast.
    `invite_shared` needs no route: Merge state already set `next_action = nudge_1` and W5's scheduler picks it up.

Settings (⋯ → Settings): Error workflow → **W16** (once built). Save and **activate** it.

**Test it now.** In the frontend, sign up as Aanya. In the Demo drawer's log you should see `signed_up 200` and `place_created 200`,
and two rows in `events_log` and one in `places`. Click **Resend last (duplicate)**: the response says `"duplicate": true` and no
new row appears. Click **Send bad payload**: you get a 400.

> Nuance from the spec: Sheets has per-minute write limits. If you see 429 errors, set the Sheets nodes' Settings → *Retry On Fail* (3 tries, 2000 ms), and send mock couples with a gap of 1200 ms or more.
> Two events for one place at the same moment can race: under the demo's load it's fine; at 10× move `places` to Supabase (see the run sheet).

---

## Part D · Seat (the deepest build)

### D1. W4 · Invite composer (on `place_created`)

1. **When Executed by Another Workflow**.
2. **Code** "Invite prompt": `w4_invite_prompt.js`.
3. **HTTP Request** "Gemini invites": POST `…/models/gemini-flash-lite-latest:generateContent`, Header Auth Gemini key, body `{{ JSON.stringify($json.gemini_body) }}`, On Error: Continue.
4. **Code** "Pick invite": `w4_pick_invite.js` (falls back to a written template if Gemini fails).
5. **Execute Workflow → Deliver**.

The builder gets an email with three options and a "Send on WhatsApp" card; they send it themselves. The partner is never contacted.

### D2. W5 · Seat clock (scheduler)

New workflow **W5 Seat clock**.

1. **Schedule Trigger**: every **30 seconds** for the demo (every 15 minutes in real use).
2. **Google Sheets** "All places": *Get Row(s)* in `places`, no filter.
3. **Code** "Due nudges": `w5_due_nudges.js` (mode *Run Once for All Items*).
4. From "Due nudges", two connections:
   - **Code** "Clock update": `return $input.all().map(i => ({ json: i.json.update }));` → **Google Sheets** *Append or Update Row* `places`, match `place_id`, map automatically.
   - **Execute Workflow → Deliver** (run once for each item).
5. Second branch from the trigger, "Flush held messages": **Google Sheets** *Get Row(s)* `outbox` filter `status` = `scheduled` → **Code**:
   ```js
   const now = Date.now();
   return $input.all().filter(i => i.json.send_at && Date.parse(i.json.send_at) <= now)
     .map(i => ({ json: { ...JSON.parse(i.json.payload_json), _row: i.json.msg_id } }));
   ```
   → **Execute Workflow → S5 Send** → **Google Sheets** *Update Row* `outbox` match `msg_id` = `{{ $json._row }}`, `status` = `sent_late`.

Activate it. With `CLOCK_SPEED=720`: nudge 1 arrives 30 s after the invite is shared, nudge 2 at 2 min, the last at 4 min, the rescue at 6 min.
High-risk places (S3 score ≥ 0.6, e.g. Product Hunt sign-ups on a phone) get the gift-led first nudge and the rescue at "24 h".
As soon as `partner_joined` arrives, Merge state clears `next_action`, and the scheduler skips the place.

### D3. W6 · Welcome and gift (on `partner_joined`) + W7 first-week plan

1. **When Executed by Another Workflow**.
2. **Code** "Welcome": `w6_welcome.js`. **IF** `{{ $json.skip }}` is not true.
3. Three connections from the IF's true output:
   - **Execute Workflow → Deliver** (the warm welcome to both, with 150 Stitches explained).
   - **Code** `return { json: $json.update };` → **Google Sheets** *Append or Update* `places` (match `place_id`).
   - **HTTP Request** "Stitches gift (mock)": POST to a logging webhook (for example a second n8n Webhook node that just appends to a `gifts` tab, or webhook.site) with body `{{ JSON.stringify($json.gift_call) }}`. In production this is Soultied's API.
4. After the Deliver call: **Code** "First-week plan": paste `w7_first_week.js`, with its input set to the welcome's place: add a Code node before it with `return { json: { place: $('Welcome').item.json.place } };`.
5. **Code** "Two plans":
   ```js
   const p = $json;
   return ['builder', 'partner'].map(who => ({ json: { place: p.place, audience: who, type: 'plan', message: p.messages[who] } }));
   ```
   → **Execute Workflow → Deliver** (run once for each item). Each person sees their own local times and gets an `.ics` file for the movie night.

> Responsible-design note for the deck: the spec's A/B ("cohort A = Stitches only, B = Stitches + 2 weeks Plus") would
> break the 48-hour promise made in public posts for half the couples. This build keeps the promise for everyone
> who joins within 48 hours, and runs the A/B on the **invite copy** instead (A = curiosity, B = offer-led). Same
> learning, no broken promise.

### D4. W6b · Trial switch-on (on `letter_opened`)

1. **When Executed by Another Workflow** → **Code** "Trial check": `w6b_trial_unlock.js` → **IF** `{{ $json.unlock }}` is true.
2. **Code** `return { json: { place_id: $json.place.place_id, code_type: 'plus_trial' } };` → **Execute Workflow → S4 Vault** (wait: on).
3. **Code** "Fill codes": `fill_codes.js` with `SOURCE_NODE = 'Trial check'`.
4. **Execute Workflow → Deliver**, then **Google Sheets** update `places` with `{{ $('Trial check').item.json.update }}` fields, and **Google Sheets** update `vault` row `code` = the code, `status` = `issued`.

Try it: Aanya and Rohan both answer today's letter in the frontend → both get "Plus is on for 2 weeks, until …" with a `PT-` code.
Paste it into **Us → Have a code?** and the frontend switches Plus on.

### D5. W8 · Quiet-week watcher

1. **Schedule Trigger**: daily 18:00 (workflow Settings → Timezone: Asia/Kolkata). For the demo, add a Manual Trigger next to it.
2. **Google Sheets** all `places` → **Code** "Quiet watch": `w8_quiet_watch.js` (Run Once for All Items).
3. **Switch** on `{{ $json.action }}`:
   - `mark` → update `places` with `{{ $json.update }}`.
   - `one_sided`, `quiet_nudge` → **Execute Workflow → Deliver** and update `places` with `{{ $json.update }}`.
   - `went_quiet` → update `places`, then **Execute Workflow → W12**.

### D6. W12 · Win-back (once, then stop for good)

**When Executed by Another Workflow** → **Code** `w12_winback.js` → **IF** not skip → **Deliver** + update `places` with `{{ $json.update }}`.
Fire it from the Demo drawer with **Mark gone quiet**.

---

## Part E · Keep, plus the approval hub

### E1. W9 · Limit → bonus night + housewarming price (on `limit_reached`)

1. **When Executed by Another Workflow** → **Code** "Limit offer": `w9_limit_offer.js` → **IF** `{{ $json.skip }}` is not true.
2. **Code** "Codes to issue":
   ```js
   const b = $json;
   return b.codes_needed.map(t => ({ json: { place_id: b.place.place_id, code_type: t } }));
   ```
   → **Execute Workflow → S4 Vault** (run once for each item, wait: on) → **Code** "Fill codes": `fill_codes.js` (Run Once for All Items, `SOURCE_NODE = 'Limit offer'`).
   If `codes_needed` is empty (a later limit after the housewarming window), connect the IF straight to Deliver instead, using an **IF** `{{ $json.codes_needed.length > 0 }}`.
3. **Execute Workflow → Deliver**, then update `places` with `{{ $('Limit offer').item.json.update }}` and mark the codes `issued` in `vault`.

Try it: in the frontend start 4 movie nights. The 4th fires `limit_reached`; you get "Tonight's movie is on us: BN-… · housewarming price ₹899 … Full refund within 7 days."
Paste the `BN-` code in **Us** → one extra movie night. Paste the `HW-` code → Plus shows ₹899 / ₹99.

### E2. W14 · Telegram approval hub

New workflow **W14 Approvals**.

**Sending a draft for approval** (used by Deliver's "needs a person" path and by W1): a **Telegram** *Send Message* node with
Chat ID = your chat id, Text = the draft plus why it's here, and *Additional Fields → Reply Markup → Inline Keyboard*:
one row with three buttons: `Approve` (callback data `approve:{{ msg_id }}`), `Reject` (`reject:{{ msg_id }}`), `Edit` (`edit:{{ msg_id }}`).
Keep callback data under 64 bytes (Telegram's limit): msg_ids like `pl_x:W1:reply:public` fit.

**Handling the tap**:

1. **Telegram Trigger**, Updates: `callback_query` and `message`. (Needs the workflow active. A bot can have only one trigger workflow, so all approvals live here.)
2. **Code** "Parse button": `w14_parse_callback.js`. Only ids in `TELEGRAM_APPROVERS` can approve.
3. **Switch** on `{{ $json.action }}`:
   - `approve` → **Google Sheets** get `outbox` row by `msg_id` → **IF** `audience` is `public`:
     - yes: update row `status` = `approved_to_post`, `approver`, `approved_at` → **Telegram** *Answer Query* (callback query id `{{ $('Parse button').item.json.callback_query_id }}`, text "Approved. Post it from your own account, then reply `posted <msg_id> <url>`").
     - no (a `needs_person` email): update `status` = `approved` → **Code** `return { json: { ...JSON.parse($json.payload_json), brand_check: 'approved_by_person' } };` → **Code** "Consent gate" (paste `s2_consent_gate.js` again: a person approving the words doesn't override consent or quiet hours) → **IF** `decision` = `send_now` → **Execute Workflow → S5 Send**.
   - `reject` → update `status` = `rejected`, `approver`, `approved_at` → Answer Query "Rejected".
   - `edit` → Answer Query "Reply with: edit <msg_id>: your new text". A reply in that format arrives as `action: edit` with `edited_text`: write it to `draft`, run **Hard rules** on it, and post it back with the buttons.
   - `not_allowed` → do nothing.
4. Optional, in W5's scheduler: `outbox` rows still `draft` after 24 h → re-post the buttons; after 72 h → `status` = `expired`.

Every decision lands in `outbox` with approver and time: that's your audit trail for "responsible by design".

---

## Part F · Find (W1, light build)

New workflow **W1 Moment listener**. Posts are collected **by a person** into `find_inbox` (never Reddit's API, never auto-posting).

1. **Schedule Trigger** every 2 minutes (or Manual for the demo) → **Google Sheets** `find_inbox` filter `status` = `new`.
2. **HTTP Request** "Classify" (Gemini, JSON) with body:
   ```
   {{ JSON.stringify({ contents: [{ role: 'user', parts: [{ text: `Classify this public post for Soultied (a shared pixel room for long-distance couples). Return ONLY JSON {"moment":"pre-departure|just apart|visa wait|settled|none","asks":string,"language":string,"likely_laptop":boolean,"couple_reachable":boolean,"uses_other_app":boolean,"risk":"none|grief|abuse|crisis","days_since_moment":number}.\nPost: """${$json.text}"""` }] }], generationConfig: { responseMimeType: 'application/json' } }) }}
   ```
3. **Code** "Score":
   ```js
   const post = $('Get new posts').item.json;
   let c = {}; try { c = JSON.parse($json.candidates[0].content.parts[0].text); } catch { c = { risk: 'crisis' }; }
   if (c.risk && c.risk !== 'none') return { json: { ...post, do_not_reply: true, icp_score: 0, c } };
   let s = 0;
   if (c.moment !== 'none' && c.moment !== 'settled' && (c.days_since_moment ?? 999) <= 90) s += 3;
   if (/watch|game|ritual|movie|show|together/i.test(c.asks || post.text)) s += 2;
   if (/^en/i.test(c.language || 'en')) s += 1;
   if (c.likely_laptop) s += 1;
   if (c.couple_reachable) s += 2;
   if (!c.uses_other_app) s += 1;
   return { json: { ...post, icp_score: s, moment: c.moment, do_not_reply: false, c } };
   ```
4. **IF** `{{ !$json.do_not_reply && $json.icp_score >= 5 }}`. False → update the `find_inbox` row `status` = `skipped` (crisis words → never reply).
5. **HTTP Request** "Draft reply" (Gemini, JSON `{"reply": string}`), prompt: answer their actual question first; mention Soultied only if it truly helps; include the 48-hour line only if they're about to separate; end with "(I help build Soultied…)"; obey these community rules: `${$json.community_rules}` (if self-promotion is banned, no mention at all).
6. **Code** `return { json: { text: JSON.parse($json.candidates[0].content.parts[0].text).reply, channel: 'reply', post: $('Score').item.json } };` → **Hard rules** → **Gemini critic** → **Decide** (same three nodes as Deliver; copy-paste them).
7. **Google Sheets** append `outbox`: `msg_id` = `fi{{ $runIndex }}{{ $itemIndex }}:W1:reply:public` (keep it short), `audience` `public`, `status` `draft`, `draft` = the reply, `brand_check`. Update `find_inbox` with `moment`, `icp_score`, `draft_reply`, `status` `drafted`.
8. **Telegram** draft with the three buttons (E2). The approver posts it by hand.

---

## Part G · Ops

### G1. W15 · Scoreboard and Monday memo

**Schedule Trigger** Monday 09:00 (+ Manual for the video) → **Google Sheets** all `places` → **Code** `w15_scoreboard.js` →
**HTTP Request** Gemini with body `{{ JSON.stringify($json.memo_body) }}` → **Telegram**: `{{ $('Scoreboard').item.json.text }}` + a blank line + `{{ $json.candidates[0].content.parts[0].text }}`.
For founder minutes, count `outbox` rows with an `approver` this week × ~1 minute each.

### G2. W16 · Errors

New workflow **W16 Errors**: **Error Trigger** → **Telegram**:
`⚠️ {{ $json.workflow.name }} failed at {{ $json.execution.lastNodeExecuted }}: {{ $json.execution.error.message }}`.
In every other workflow: Settings → Error workflow → W16. Mock data comes from the frontend's Demo drawer ("Send mock couples").

### G3. Delete my data (DPDP / GDPR)

New workflow **Delete my data**: **Webhook** POST `soultied/delete` (Header Auth, same CORS) → **Respond to Webhook** 200 →
for each of `places`, `events_log`, `outbox`: **Google Sheets** *Get Row(s)* filter `place_id` → **Code** sort by `row_number` descending
(`return $input.all().sort((a, b) => b.json.row_number - a.json.row_number);`) → **Google Sheets** *Delete Rows or Columns*: Rows, Start Row Number `{{ $json.row_number }}`, Number to delete `1`.
Deleting bottom-up keeps the row numbers valid. The frontend's **Us → Delete our data** calls it.

---

## Part H · The demo run (matches the 5-minute script)

Before recording: `DRY_RUN` true, `CLOCK_SPEED` 720, W5 scheduler every 30 s, all workflows active (deactivate W5 again afterwards to save executions), the Sheet and Telegram open side by side, a fresh browser profile (Demo drawer → **Reset room**).

| Time | Do this | Where it shows |
|---|---|---|
| 0:00 | Scoreboard empty; one line on the leak (57% of built places stay empty) | Sheet, Telegram |
| 0:30 | Sign up as **Aanya**, Delhi, partner **Rohan**, line "I miss our Sunday chai." | `places` row, Telegram: W4's three invite options + forward card |
| 1:00 | Invite → **Copy** | `invite_shared`; 30 s later, nudge 1 in Telegram + test inbox |
| 1:30 | Demo drawer → **Resend last (duplicate)** → response `duplicate: true`. Send 6 mock couples → `no_consent` place appears in `outbox` as `skipped_no_consent`; `missing_tz` place has `tz_flag` | drawer log, `outbox` |
| 2:10 | Open Rohan's page (phone view), country **Canada**, answer the letter, **Take my seat** | `partner_joined`; `next_action` cleared; no more nudges |
| 2:30 | Welcome to both (150 Stitches explained), first-week plan "9:30 PM Delhi / 11:00 AM Toronto"-style local times with .ics | test inbox, Telegram |
| 2:50 | Aanya answers the letter → the fire lights → W6b: "Plus is on for 2 weeks" with a `PT-` code | frontend, inbox |
| 3:15 | (Skip the trial: in `places`, clear `plus_status` for the demo place) Start 4 movie nights → `limit_reached` → bonus night + ₹899 housewarming price | Telegram |
| 3:40 | Show a hype draft failing S1: run W4's Hard rules on "Unlock premium engagement features! Hurry!!" (pin data) → `needs_person` → Telegram buttons | Telegram |
| 4:00 | W1: run on the sample posts: the crisis post is skipped, the Toronto post scores 8, the draft appears in Telegram → **Approve** → `approved_to_post` | `find_inbox`, `outbox` |
| 4:40 | Run W15 manually → scoreboard + memo in Telegram | Telegram |

n8n Cloud does not sleep, so you can record any time.

---

## Part I · Export for submission

1. Each workflow → ⋯ → **Download** (JSON). Credentials are referenced by name only; no keys are inside. Search each file for `re_`, `AIza` and your bot token to be sure.
2. Put the JSON files in `n8n/workflows/`, commit, and share the repo, along with this guide as setup notes.
3. Set `DRY_RUN` to false only when the founder approves real sending.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Drawer log says `failed … CORS` | Webhook node → Options → Allowed Origins must include `http://localhost:5173` exactly. The production URL (`/webhook/`) needs the workflow **active**; the test URL (`/webhook-test/`) only works while "Listen for test event" is on |
| `403` / `Authorization data is wrong` | Secret in the Demo drawer ≠ the `Soultied secret` credential |
| `ENV` values look wrong | Check the settings block at the top of that Code node (or your n8n Variables) |
| Sheets `429` | Retry On Fail on Sheets nodes, longer mock gap |
| Sheets writes a `row_number` column | Delete it; Merge state already strips it |
| Telegram Trigger won't activate | Only one workflow per bot can hold the Telegram Trigger; deactivate any other one |
| No emails arrive | Resend test mode only delivers to your own sign-up address: set `TEST_INBOX` to it |
| Nothing happens at night | `QUIET_HOURS_OFF=true`, or the messages are waiting in `outbox` as `scheduled` until 9 AM local |
