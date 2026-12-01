// Runs every Code-node file with n8n-style stubs ($json, $input, $env, $('Node')) through one couple's life.
//   node n8n/code/test_harness.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';

const dir = dirname(fileURLToPath(import.meta.url));
const env = { CLOCK_SPEED: '1', SITE_URL: 'http://localhost:5173', DRY_RUN: 'true', TEST_INBOX: 'test@example.com', TELEGRAM_APPROVERS: '111', QUIET_HOURS_OFF: 'true' };

function run(file, { json = {}, items = [], nodes = {} } = {}) {
  const src = readFileSync(join(dir, file), 'utf8');
  const $ = name => { if (!(name in nodes)) throw new Error(`no node ${name}`); return { item: { json: nodes[name] }, first: () => ({ json: nodes[name] }) }; };
  const src_items = items.length ? items : [json];
  const $input = { all: () => src_items.map(j => ({ json: j })), first: () => ({ json: src_items[0] }) };
  const fn = new Function('$json', '$input', '$vars', '$', 'Buffer', src);
  return fn(json, $input, env, $, Buffer);
}
const H = 3600e3;
const iso = t => new Date(t).toISOString();
const t0 = Date.now() - 10 * H;

function payload(event, user, at, props = {}) {
  return { body: { event, at: iso(at), place_id: 'pl_test', user_id: user, country: user === 'u_b' ? 'IN' : 'CA', timezone: user === 'u_b' ? 'Asia/Kolkata' : 'America/Toronto', source: 'reddit', channel: 'web', consent: { email: true, push: false }, props: { role: user === 'u_b' ? 'builder' : 'partner', name: user === 'u_b' ? 'Aanya' : 'Rohan', email: user === 'u_b' ? 'aanya@example.com' : 'rohan@example.com', device: 'laptop', ...props } } };
}
function step(row, p) {
  const v = run('w0_validate.js', { json: p }).json;
  assert.ok(v.valid, 'valid: ' + v.errors);
  return run('w0_merge_state.js', { json: row, nodes: { Validate: v } }).json;
}

// --- W0 validate edge cases
let v = run('w0_validate.js', { json: { body: { event: 'partner_jumped', place_id: 'x' } } }).json;
assert.equal(v.valid, false); console.log('✓ bad payload rejected:', v.errors.slice(0, 3).join(', '));
v = run('w0_validate.js', { json: { body: { ...payload('signed_up', 'u_b', t0).body, timezone: '' } } }).json;
assert.equal(v.timezone, 'Asia/Kolkata'); assert.equal(v.tz_flag, true); console.log('✓ missing tz → country default + tz_flag');
assert.equal(v.dedupe_key, `pl_test|signed_up|${iso(t0)}`); console.log('✓ dedupe key = place|event|at');

// --- lifecycle through Merge state
let row = {};
row = step(row, payload('signed_up', 'u_b', t0 - 20 * 60e3));
row = step(row, payload('place_created', 'u_b', t0 - 10 * 60e3, { partner_name: 'Rohan', line: 'I miss our Sunday chai.' }));
assert.ok(row.risk_score > 0 && row.risk_score < 1); console.log('✓ place_created, risk', row.risk_score, 'cohort', row.cohort);
row = step(row, payload('invite_shared', 'u_b', t0));
assert.equal(row.status, 'invite_shared'); assert.equal(row.next_action, 'nudge_1');
assert.equal(Date.parse(row.next_action_at), t0 + 6 * H); console.log('✓ invite_shared → nudge_1 at +6h');

// --- W5 scheduler: nudge_1 is due (invite was 10h ago)
let due = run('w5_due_nudges.js', { items: [row, { place_id: 'pl_other', status: 'seated' }] });
assert.equal(due.length, 1); assert.equal(due[0].json.message.step, 'nudge_1');
console.log('✓ W5 due:', due[0].json.message.subject, '| next', due[0].json.update.next_action);
console.log('   ', due[0].json.message.text.split('\n')[0]);
const beforeNudge = { ...row };
row = { ...row, ...due[0].json.update };

// --- S2: builder gets it (quiet hours off); partner is not seated yet
let gate = run('s2_consent_gate.js', { json: { place: beforeNudge, audience: 'both', type: 'seat_nudge', message: due[0].json.message } });
assert.equal(gate[0].json.decision, 'send_now'); assert.equal(gate[1].json.reason, 'partner_not_seated');
assert.equal(gate[0].json.subject, due[0].json.message.subject);
console.log('✓ S2 builder send_now, partner skipped (not seated), message carried through');
gate = run('s2_consent_gate.js', { json: { place: { ...beforeNudge, consent_email: 'FALSE' }, audience: 'builder', type: 'seat_nudge' } });
assert.equal(gate[0].json.reason, 'skipped_no_consent'); console.log('✓ S2 no consent → skipped_no_consent');
gate = run('s2_consent_gate.js', { json: { place: { ...beforeNudge, nudges_sent: 3 }, audience: 'builder', type: 'seat_nudge' } });
assert.equal(gate[0].json.reason, 'cap_reached'); console.log('✓ S2 4th seat nudge → cap_reached');
env.QUIET_HOURS_OFF = 'false';
gate = run('s2_consent_gate.js', { json: { place: beforeNudge, audience: 'builder', type: 'seat_nudge' } });
console.log('✓ S2 with quiet hours on (IST now):', gate[0].json.decision, gate[0].json.send_at || '');
env.QUIET_HOURS_OFF = 'true';

// --- S1
let s1 = run('s1_hard_rules.js', { json: { text: 'Unlock premium engagement features! Hurry, limited time!!', channel: 'whatsapp' } }).json;
assert.equal(s1.hard_pass, false); console.log('✓ S1 hype blocked:', s1.hard_reasons.join('; '));
s1 = run('s1_hard_rules.js', { json: { text: due[0].json.message.forward_text, channel: 'whatsapp' } }).json;
assert.equal(s1.hard_pass, true, s1.hard_reasons.join()); console.log('✓ S1 nudge forward text passes hard rules');
const gem = t => ({ candidates: [{ content: { parts: [{ text: t }] } }] });
let d = run('s1_decide.js', { json: gem('{"pass":true,"reasons":[],"tone":"cosy"}'), nodes: { 'Hard rules': s1 } }).json;
assert.equal(d.brand_check, 'pass');
d = run('s1_decide.js', { json: gem('not json'), nodes: { 'Hard rules': s1 } }).json;
assert.equal(d.brand_check, 'fail'); assert.ok(d.redraft_body); console.log('✓ S1 critic parse failure = fail, redraft prepared');
d = run('s1_decide.js', { json: gem('{"pass":true,"reasons":[],"tone":"pushy"}'), nodes: { 'Hard rules': s1 } }).json;
assert.equal(d.brand_check, 'fail'); console.log('✓ S1 pushy tone = fail');

// --- S5
const s5 = run('s5_prepare.js', { json: { ...gate[0].json, workflow: 'W5', step: 'nudge_1', subject: 'Hi', text: 'Hello\n\nthere', forward_text: 'fwd', link: 'http://x' } }).json;
assert.deepEqual(s5.resend_body.to, ['test@example.com']); assert.ok(s5.resend_body.subject.startsWith('[DRY RUN]'));
console.log('✓ S5 DRY_RUN reroutes to TEST_INBOX, msg_id', s5.msg_id);

// --- partner joins at +8h → clock cancelled, trial pending
row = step(row, payload('partner_joined', 'u_p', t0 + 8 * H));
assert.equal(row.status, 'seated'); assert.equal(row.next_action, ''); assert.ok(JSON.parse(row.offer_flags).trial_pending);
assert.equal(run('w5_due_nudges.js', { items: [{ ...row, next_action: 'nudge_2', next_action_at: iso(t0) }] }).length, 0);
console.log('✓ partner_joined → seated, nudges cancelled, hours_to_seat', row.hours_to_seat);

// --- W6 welcome
const w6 = run('w6_welcome.js', { json: { event: {}, place: row } }).json;
assert.match(w6.message.text, /150 Stitches, Soultied's little currency/);
const s1w = run('s1_hard_rules.js', { json: { text: w6.message.text, channel: 'email', first_stitches: true } }).json;
assert.equal(s1w.hard_pass, true, s1w.hard_reasons.join()); console.log('✓ W6 welcome passes S1 hard rules');
row = { ...row, ...w6.update };
assert.equal(run('w6_welcome.js', { json: { place: row } }).json.skip, true); console.log('✓ W6 welcome only once');

// --- W7 plan
const w7 = run('w7_first_week.js', { json: { place: row } }).json;
console.log('✓ W7 movie night', w7.movie_night_utc, 'both in 7-11 PM:', w7.both_in_window);
console.log('   ', w7.messages.builder.text.split('\n')[4]);
console.log('   ', w7.messages.partner.text.split('\n')[4]);
assert.match(w7.messages.builder.ics, /BEGIN:VEVENT/);

// --- letters: trial unlock only when both open
row = step(row, payload('letter_opened', 'u_p', t0 + 8.1 * H));
let tu = run('w6b_trial_unlock.js', { json: { place: row } }).json;
assert.equal(tu.unlock, false); console.log('✓ W6b one letter only →', tu.reason);
row = step(row, payload('letter_opened', 'u_b', t0 + 9 * H));
tu = run('w6b_trial_unlock.js', { json: { place: row } }).json;
assert.equal(tu.unlock, true); console.log('✓ W6b both letters → trial on:', tu.message.text.split('\n')[0]);
row = { ...row, ...tu.update };

// --- W9 limit: in trial → skip; off trial → bonus night + housewarming
let w9 = run('w9_limit_offer.js', { json: { event: { props: { feature: 'movie_night' }, user_id: 'u_b' }, place: row } }).json;
assert.equal(w9.skip, true); console.log('✓ W9 during trial → skip');
row = { ...row, plus_status: '', trial_until: '' };
row = step(row, payload('limit_reached', 'u_b', Date.now() - 60e3, { feature: 'movie_night' }));
w9 = run('w9_limit_offer.js', { json: { event: { props: { feature: 'movie_night' }, user_id: 'u_b', country: 'IN' }, place: row } }).json;
assert.deepEqual(w9.codes_needed, ['bonus_night', 'housewarming']);
// codes are filled in (S4) before the brand check runs
const filled = w9.message.text.replace('{{BONUS_NIGHT}}', 'BN-7K2Q9M').replace('{{HOUSEWARMING}}', 'HW-4T8P2X');
const s1l = run('s1_hard_rules.js', { json: { text: filled, channel: 'email' } }).json;
assert.equal(s1l.hard_pass, true, s1l.hard_reasons.join());
console.log('✓ W9 first limit → bonus night + housewarming, audience', w9.audience);
console.log('   ', w9.message.text.split('\n\n')[1]);
row = { ...row, ...w9.update };
w9 = run('w9_limit_offer.js', { json: { event: { props: { feature: 'escape_room' }, user_id: 'u_b' }, place: row } }).json;
assert.deepEqual(w9.codes_needed, []); console.log('✓ W9 later limit → price only, no second bonus night');

// --- W8 quiet watch on an old couple
const old = { ...row, status: 'first_week', partner_joined_at: iso(Date.now() - 9 * 24 * H), builder_letter_at: iso(Date.now() - 5 * 24 * H), partner_letter_at: iso(Date.now() - 5 * 24 * H), last_letter_both_at: iso(Date.now() - 5 * 24 * H), offer_flags: '{"both_day1":true}' };
let w8 = run('w8_quiet_watch.js', { items: [old] });
assert.equal(w8[0].json.action, 'quiet_nudge'); console.log('✓ W8 neither active 3 days in week 2 → quiet_nudge to both');
const oneSided = { ...old, builder_letter_at: iso(Date.now() - 2 * H) };
w8 = run('w8_quiet_watch.js', { items: [oneSided] });
assert.equal(w8[0].json.action, 'one_sided'); assert.equal(w8[0].json.audience, 'builder'); console.log('✓ W8 one-sided → prompt the active one only:', w8[0].json.message.text.split(';')[0]);

// --- W14
const w14 = run('w14_parse_callback.js', { json: { callback_query: { id: 'cq1', data: 'approve:pl_test:W1:reply:public', from: { id: 111, username: 'founder' }, message: { chat: { id: 5 } } } } }).json;
assert.equal(w14.action, 'approve'); assert.equal(w14.msg_id, 'pl_test:W1:reply:public');
assert.equal(run('w14_parse_callback.js', { json: { callback_query: { data: 'approve:x', from: { id: 999 } } } }).json.action, 'not_allowed');
console.log('✓ W14 whitelisted approve parsed; stranger → not_allowed');

// --- W4 invite: Gemini failure falls back to the template; S1 passes on the whole message
const w4p = run('w4_invite_prompt.js', { json: { event: { props: {} }, place: row } }).json;
assert.ok(w4p.gemini_body.contents[0].parts[0].text.includes('saved them the seat') && w4p.gemini_body.contents[0].parts[0].text.includes('I miss our Sunday chai'));
const w4 = run('w4_pick_invite.js', { json: { error: 'quota' }, nodes: { 'Invite prompt': w4p } }).json;
assert.ok(w4.message.forward_text.includes('/?join=pl_test'));
const s1i = run('s1_hard_rules.js', { json: w4 }).json;
assert.equal(s1i.hard_pass, true, s1i.hard_reasons.join()); console.log('✓ W4 fallback invite + link passes S1:', w4.message.forward_text.slice(0, 70) + '…');
const w4ok = run('w4_pick_invite.js', { json: gem('{"message":"Rohan, our tiny room is ready and I answered today’s question; yours unlocks mine."}'), nodes: { 'Invite prompt': w4p } }).json;
assert.equal(w4ok.message.text.includes('1.'), false); assert.ok(w4ok.message.forward_text.endsWith(w4ok.message.link));
const s1u = run('s1_hard_rules.js', { json: w4ok }).json;
assert.equal(s1u.hard_pass, false); console.log('✓ W4 sends ONE curated invite (link kept whole); a Gemini line saying "unlocks" is caught by S1:', s1u.hard_reasons[0]);
const tooLong = run('w4_pick_invite.js', { json: gem(JSON.stringify({ message: 'x'.repeat(230) })), nodes: { 'Invite prompt': w4p } }).json;
assert.ok(tooLong.message.forward_text.length <= 300 && tooLong.message.forward_text.endsWith(tooLong.message.link)); console.log('✓ W4 falls back to the written invite when Gemini runs long');

// --- redraft → second pass; decide reads the named node
const dec = run('s1_decide.js', { json: gem('{"pass":false,"reasons":["uses unlock"],"tone":"neutral"}'), nodes: { 'Hard rules': s1u } }).json;
const red = run('take_redraft.js', { json: gem('{"text":"Here are three ways to invite Rohan.","forward_text":"Our tiny room is ready. Answer today\'s question to see mine."}'), nodes: { Decide: dec } }).json;
assert.equal(red.message.redrafted, true); assert.ok(!/unlock/i.test(red.message.forward_text));
assert.equal(run('s1_hard_rules.js', { json: red }).json.hard_pass, true); console.log('✓ redraft replaces text and passes the second hard-rules check');

// --- fill codes
const lo = run('w9_limit_offer.js', { json: { event: { props: { feature: 'movie_night' }, user_id: 'u_b' }, place: { ...row, offer_flags: '{}', builder_country: 'IN' } } }).json;
const fc = run('fill_codes.js', { items: [{ code: 'BN-7K2Q9M', type: 'bonus_night' }, { code: 'HW-4T8P2X', type: 'housewarming' }], nodes: { 'Limit offer': lo } });
assert.ok(fc[0].json.message.text.includes('BN-7K2Q9M') && fc[0].json.message.text.includes('HW-4T8P2X'));
assert.throws(() => run('fill_codes.js', { items: [{ code: 'BN-7K2Q9M', type: 'bonus_night' }], nodes: { 'Limit offer': lo } }));
console.log('✓ fill_codes fills both codes, throws if the vault ran out');

// --- W12 once
const wb = run('w12_winback.js', { json: { place: old } }).json;
assert.equal(wb.audience, 'both'); assert.equal(run('w12_winback.js', { json: { place: { ...old, ...wb.update } } }).json.skip, true);
console.log('✓ W12 win-back once:', wb.message.text.split('.')[0]);

// --- Telegram Start link → curated welcome
const st = run('w14_parse_callback.js', { json: { message: { text: '/start pl_9yd8tonmsh-b', chat: { id: 555 }, from: { id: 555, first_name: 'Aanya' } } } }).json;
assert.equal(st.action, 'start'); assert.equal(st.role, 'builder'); assert.equal(st.place_id, 'pl_9yd8tonmsh'); assert.equal(st.chat_id, '555');
assert.equal(run('w14_parse_callback.js', { json: { message: { text: 'hi', chat: { id: 9 }, from: { id: 9 } } } }).json.action, 'not_allowed');
const notJoined = { ...beforeNudge, builder_telegram_ok: 'TRUE', gift_deadline: iso(Date.now() + 20 * H) };
const wp = run('w14_tg_welcome.js', { json: notJoined, nodes: { 'Parse button': st } }).json;
assert.match(wp.fallback, /seat is saved next to yours/); assert.ok(wp.image_url.endsWith('/img/room-waiting.png')); assert.ok(!wp.gemini_body);
const pn = run('w14_pick_note.js', { json: {}, nodes: { 'Welcome note prompt': wp } }).json;
assert.equal(pn.update.builder_tg_chat, '555'); assert.equal(pn.outbox_row.brand_check, 'template'); assert.equal(pn.image_url, wp.image_url);
const seatedWp = run('w14_tg_welcome.js', { json: { ...notJoined, partner_joined_at: iso(Date.now()), partner_name: 'Rohan' }, nodes: { 'Parse button': st } }).json;
assert.match(seatedWp.fallback, /^Welcome home, Aanya\. You and Rohan are both in your little room now\./); assert.ok(seatedWp.image_url.endsWith('room-together.png')); assert.ok(pn.note.startsWith(wp.fallback) && pn.note.includes('/?join=')); console.log('✓ Start link → fixed, factual welcome (no AI), room picture; invite link only before the partner joins:', pn.note.slice(0, 60) + '…');
const m2 = step({ ...row }, payload('signed_up', 'u_b', Date.now(), { phone: '+919876543210', telegram_ok: true }));
assert.equal(m2.builder_phone, "'+919876543210"); assert.equal(m2.builder_telegram_ok, true); console.log('✓ W0 stores phone and Telegram choice');

// --- plain /start → share contact → match by phone → welcome with invite link
assert.equal(run('w14_parse_callback.js', { json: { message: { text: '/start', chat: { id: 7 }, from: { id: 7, first_name: 'Alok' } } } }).json.action, 'hello');
const ct = run('w14_parse_callback.js', { json: { message: { contact: { phone_number: '919876543210', user_id: 7 }, chat: { id: 7 }, from: { id: 7, first_name: 'Alok' } } } }).json;
assert.equal(ct.action, 'contact');
assert.equal(run('w14_parse_callback.js', { json: { message: { contact: { phone_number: '911111111111', user_id: 99 }, chat: { id: 7 }, from: { id: 7 } } } }).json.action, 'contact_other');
const rooms = [{ place_id: 'pl_other', builder_phone: '+911111111111', updated_at: '1' }, { ...beforeNudge, builder_phone: "+91 98765 43210", builder_telegram_ok: 'TRUE', updated_at: '2' }];
const mp = run('w14_match_phone.js', { items: rooms, nodes: { 'Parse button': ct } });
assert.equal(mp[0].json.matched, true); assert.equal(mp[0].json._who.place_id, 'pl_test'); assert.equal(mp[0].json._who.chat_id, '7');
assert.equal(run('w14_match_phone.js', { items: rooms, nodes: { 'Parse button': { ...ct, phone: '910000000000' } } })[0].json.matched, false);
const wp2 = run('w14_tg_welcome.js', { json: mp[0].json, nodes: { 'Parse button': ct } }).json;
assert.ok(wp2.invite_link.includes('join=pl_test')); assert.equal(wp2.chat_id, '7');
const pn2 = run('w14_pick_note.js', { json: {}, nodes: { 'Welcome note prompt': wp2 } }).json;
assert.ok(pn2.note.includes('/?join=pl_test')); console.log('✓ plain /start → own number shared → matched by phone → welcome ends with the invite link');

// --- free Plus must keep its condition
const bad = run('s1_hard_rules.js', { json: { message: { text: '1. Come in.\n\n3. Whenever you join Soultied, we both get 2 weeks of Plus. See you there.', channel: 'email' } } }).json;
assert.equal(bad.hard_pass, false); assert.match(bad.hard_reasons.join(), /without the join-within-2-days/);
for (const okText of ['If you join within two days, we both get two weeks of Plus.', 'Joining within 2 days gives us both 2 weeks of Plus free', 'If Rohan joins by Thursday 9 PM your time, you both get 2 weeks of Plus.', 'And because you moved in within 48 hours: 2 weeks of Plus are yours.', "You both opened today's letter, so Plus is on for 2 weeks"]) {
  const r2 = run('s1_hard_rules.js', { json: { text: okText, channel: 'email' } }).json;
  assert.equal(r2.hard_pass, true, okText + ' -> ' + r2.hard_reasons.join());
}
console.log('✓ S1 rejects free Plus without its condition, accepts every conditional wording');

// --- W17 sync view: names and answers, never contact details
const rowL = step({ ...row }, payload('letter_opened', 'u_p', Date.now(), { answer: 'A Sunday movie', letter_date: '2026-12-01' }));
assert.equal(rowL.partner_letter_answer, 'A Sunday movie');
const pv = run('w17_public_view.js', { json: { ...rowL, partner_letter_date: "'2026-12-01", builder_phone: "'+91999", partner_email: 'x@y.z' } }).json;
assert.equal(pv.partner.letter_answer, 'A Sunday movie'); assert.equal(pv.partner.letter_date, '2026-12-01');
assert.ok(!JSON.stringify(pv).includes('@') && !JSON.stringify(pv).includes('+91'));
assert.equal(run('w17_public_view.js', { json: {} }).json.found, false);
console.log('✓ W17 returns partner + letter answers, never emails or phones');

// --- messaging rule: brand phrases, stop/fewer, budget, quiet when active
assert.equal(run('s1_hard_rules.js', { json: { text: 'Hi Aanya, just checking in. We miss you!', channel: 'email' } }).json.hard_pass, false);
console.log('✓ S1 blocks "just checking in" and "we miss you"');
const seatedP = { ...beforeNudge, status: 'first_week', partner_email: 'rohan@example.com', partner_consent_email: 'TRUE', partner_tz: 'America/Toronto' };
const g = (place, type, history = [], audience = 'builder') => run('s2_consent_gate.js', { json: { place, audience, type, message: { subject: 's' }, history } }).map(i => i.json);
assert.equal(g({ ...seatedP, builder_msg_level: 'stop' }, 'welcome')[0].reason, 'unsubscribed');
assert.equal(g({ ...seatedP, builder_msg_level: 'fewer' }, 'limit_offer')[0].reason, 'fewer_messages');
assert.equal(g({ ...seatedP, builder_msg_level: 'fewer' }, 'welcome')[0].decision, 'send_now');
console.log('✓ S2 stop = nothing; fewer = earned messages only');
const DAYD = 864e5 / Number(env.CLOCK_SPEED || 1); // the same clock the Code nodes read
const sentAgo = (ms, who = 'builder') => ({ audience: who, status: 'sent', sent_at: iso(Date.now() - ms) });
let d1 = g(seatedP, 'plan', [sentAgo(DAYD / 4)]);
assert.equal(d1[0].decision, 'send_at'); assert.equal(d1[0].reason, 'budget_day');
assert.equal(g(seatedP, 'trial_on', [sentAgo(DAYD / 4)])[0].decision, 'send_now');
let d3 = g(seatedP, 'limit_offer', [sentAgo(DAYD * 1.5), sentAgo(DAYD * 2.5), sentAgo(DAYD * 3.5)]);
assert.equal(d3[0].reason, 'budget_week_too_far');
assert.equal(g(seatedP, 'plan', [sentAgo(DAYD / 4, 'partner')])[0].decision, 'send_now'); // the budget is per person
console.log('✓ S2 budget: 1/day and 3/week per person; earned messages still go; over-budget waits or drops');
const busy = { ...seatedP, builder_letter_at: iso(Date.now() - DAYD / 10), partner_letter_at: iso(Date.now() - DAYD / 10) };
assert.equal(g(busy, 'quiet_nudge', [], 'both')[0].reason, 'both_active_today');
assert.equal(g(busy, 'trial_on', [], 'both')[0].decision, 'send_now');
console.log('✓ S2 stays quiet with helpful messages when both opened Soultied today');
const s5b = run('s5_prepare.js', { json: { ...g(seatedP, 'welcome')[0], workflow: 'W6', step: 'welcome', subject: 'Hi', text: 'Hello' } }).json;
assert.ok(s5b.resend_body.text.includes('?prefs=fewer&place=pl_test&who=builder') && s5b.resend_body.html.includes('?prefs=stop&amp;place=pl_test'));
assert.ok(s5b.resend_body.headers['List-Unsubscribe'].includes('prefs=stop'));
assert.equal(s5b.outbox_row.status, 'sent'); assert.equal(s5b.outbox_row.brand_check, 'pass');
console.log('✓ S5 emails carry Fewer / Stop links and a List-Unsubscribe header, and log status + brand check');
const pr = step({ ...seatedP }, { body: { event: 'prefs_changed', at: iso(Date.now()), place_id: 'pl_test', user_id: 'prefs_builder', country: '', timezone: '', source: 'email', channel: 'email', consent: { email: false, push: false }, props: { role: 'builder', level: 'fewer' } } });
assert.equal(pr.builder_msg_level, 'fewer'); assert.equal(pr.builder_email, seatedP.builder_email); assert.equal(pr.builder_user_id, seatedP.builder_user_id);
console.log('✓ W0 prefs_changed sets the level and leaves the profile alone');

// --- W18 watch-party bridge
const party = (min, n, hasPlace = false) => ({ body: { party_id: 'wp1', duration_min: min, has_shared_place: hasPlace,
  participants: [{ user_id: 'u_a', has_account: true, name: 'Priya', email: 'p@example.com', consent_email: true, timezone: 'Asia/Kolkata' }, ...Array.from({ length: n - 1 }, (_, i) => ({ anon_id: 'anon' + i, has_account: false }))] } });
const bc = run('w18_bridge_check.js', { json: party(112, 2) }).json;
assert.equal(bc.eligible, true); assert.equal(bc.email_candidates, 1);
assert.equal(run('w18_bridge_check.js', { json: party(10, 2) }).json.eligible, false);
assert.equal(run('w18_bridge_check.js', { json: party(112, 3) }).json.eligible, false);
assert.equal(run('w18_bridge_check.js', { json: party(112, 2, true) }).json.eligible, false);
const bm = run('w18_bridge_message.js', { items: [], nodes: { 'Bridge check': bc } });
assert.equal(bm.length, 1); assert.match(bm[0].json.message.text, /within 2 days, you get 2 weeks of Plus/);
assert.ok(!/Priya|movie with|1 h/.test(bm[0].json.message.text));
assert.equal(run('s1_hard_rules.js', { json: bm[0].json }).json.hard_pass, true);
assert.equal(run('w18_bridge_message.js', { items: [{ msg_id: 'x', workflow: 'W18', status: 'sent', sent_at: iso(Date.now() - DAYD) }], nodes: { 'Bridge check': bc } }).length, 0);
const later = run('w18_bridge_message.js', { items: [{ msg_id: 'x', workflow: 'W18', status: 'sent', sent_at: iso(Date.now() - 8 * DAYD) }], nodes: { 'Bridge check': bc } });
assert.ok(!/Plus/.test(later[0].json.message.text));
console.log('✓ W18: only 20+ min, exactly 2, no place; once a week; gift once per pair; neutral copy passes S1');

// --- W15
const w15 = run('w15_scoreboard.js', { items: [row, old, { place_id: 'p3', source: 'producthunt', status: 'invite_shared', invite_shared_at: iso(t0), cohort: 'A' }] });
console.log('✓ W15\n' + w15[0].json.text);
console.log('\nAll Code-node checks passed.');
