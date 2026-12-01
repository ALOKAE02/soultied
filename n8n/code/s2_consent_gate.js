// S2 · Consent, preferences, budget and quiet-hours gate  (Code node in Deliver and W14, Mode: Run Once for All Items,
// because it returns one item per recipient)
// Input $json: { place: <places row>, audience: 'builder'|'partner'|'both', type: <message type>, message: {...},
//                history?: [{ audience, status, sent_at }] (this place's outbox rows, read at the start of Deliver) }
// Output: one item per recipient = the message + { who, email, name, tz, decision: 'send_now'|'send_at'|'skip', send_at, reason }
//
// The rule: message only when it helps the two of them do something together that they haven't done yet.
//  - Tiers: earned (they asked for it or unlocked it) always go out; helpful and commercial respect every limit below.
//  - Preferences: "stop" = nothing; "fewer" = earned messages only.
//  - Budget per person, across all channels: at most 1 message a day and 3 a week. Earned messages count toward it
//    but are never blocked by it; helpful and commercial ones wait for the next free slot (dropped if that is > 3 days away).
//  - Quiet when active: if both opened Soultied today, helpful messages are not sent.
//  - Lifetime caps (seat nudges, bonus night, win-back) and quiet hours 9 AM to 9:30 PM in the reader's time zone.
// Caps: callers pass `place` as it was BEFORE this message (nudges_sent, offer_flags.sent), so n already sent
// means this one is number n+1 and is allowed while n < cap.
// ---- settings (n8n Cloud blocks $env). Edit the values here, or create n8n Variables with the same
// names (Overview → Variables, if your plan has it) and they win over these. Keep this block identical in every node.
const ENV = { DRY_RUN: 'true', DRY_RUN_EMAIL: 'true', TEST_INBOX: 'you@example.com', CLOCK_SPEED: '720', QUIET_HOURS_OFF: 'true',
  SITE_URL: 'https://alokae02.github.io/soultied', RESEND_FROM: 'Soultied <onboarding@resend.dev>', TELEGRAM_APPROVERS: '' };
for (const k of Object.keys(ENV)) { try { const v = $vars[k]; if (v !== undefined && v !== null && v !== '') ENV[k] = String(v); } catch { /* no Variables */ } }
// ----
const CAPS = { seat_nudge: 3, seat_rescue: 1, quiet_nudge: 1, one_sided: 1, win_back: 1, date_night: 1, bonus_night: 1 };
const TIER = {
  invite: 'earned', welcome: 'earned', trial_on: 'earned', tg_welcome: 'earned',
  seat_nudge: 'helpful', seat_rescue: 'helpful', plan: 'helpful', quiet_nudge: 'helpful', one_sided: 'helpful',
  win_back: 'helpful', date_night: 'helpful', bridge: 'helpful',
  bonus_night: 'commercial', limit_offer: 'commercial',
};
// a "day" follows the demo clock, like the seat nudges (CLOCK_SPEED 720: one day passes in 2 minutes)
const DAY_MS = 864e5 / Number(ENV.CLOCK_SPEED || 1), MAX_PER_DAY = 1, MAX_PER_WEEK = 3, MAX_DEFER_MS = 3 * DAY_MS;
const toBool = v => v === true || String(v).toLowerCase() === 'true';
const SEATED = ['seated', 'first_week', 'habit', 'active', 'trial', 'plus', 'quiet', 'won_back'];

function localMinutes(date, tz) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const h = +parts.find(p => p.type === 'hour').value, m = +parts.find(p => p.type === 'minute').value;
  return h * 60 + m;
}
// the first moment at or after `from` that falls inside 9 AM to 9:30 PM in tz
function nextWindow(tz, from = new Date()) {
  const START = 9 * 60, END = 21 * 60 + 30;
  const mins = localMinutes(from, tz);
  if (ENV.QUIET_HOURS_OFF === 'true' || (mins >= START && mins <= END)) return from;
  const wait = mins < START ? START - mins : 24 * 60 - mins + START;
  return new Date(from.getTime() + wait * 60e3);
}

const now = Date.now();
const out = [];
for (const input of $input.all().map(i => i.json)) {
  const { place, audience, type, message = {} } = input;
  const history = Array.isArray(input.history) ? input.history : [];
  const tier = TIER[type] || 'helpful';
  const flags = (() => { try { return JSON.parse(place.offer_flags || '{}'); } catch { return {}; } })();
  const sent = { ...(flags.sent || {}) };
  if (type === 'seat_nudge' || type === 'seat_rescue') sent.seat_nudge = Number(place.nudges_sent || 0);
  const recent = t => t && now - Date.parse(t) < DAY_MS;
  const bothActiveToday = recent(place.builder_letter_at) && recent(place.partner_letter_at);

  const who = audience === 'both' ? ['builder', 'partner'] : [audience];
  for (const w of who) {
    const pre = w + '_';
    const consent = w === 'builder' ? toBool(place.consent_email) : toBool(place.partner_consent_email);
    const level = String(place[pre + 'msg_level'] || 'all').toLowerCase();
    const r = { ...message, brand_check: input.brand_check || 'pass', place_id: place.place_id, who: w, email: place[pre + 'email'] || '',
      name: place[pre + 'name'] || '', tz: place[pre + 'tz'] || 'Asia/Kolkata', type, tier };
    const skip = reason => out.push({ ...r, decision: 'skip', reason });

    if (w === 'partner' && !SEATED.includes(place.status)) { skip('partner_not_seated'); continue; }
    if (level === 'stop') { skip('unsubscribed'); continue; }
    if (level === 'fewer' && tier !== 'earned') { skip('fewer_messages'); continue; }
    if (!consent) { skip('skipped_no_consent'); continue; }
    if (!r.email) { skip('no_email'); continue; }
    if (CAPS[type] !== undefined && (sent[type] || 0) >= CAPS[type]) { skip('cap_reached'); continue; }
    if (tier === 'helpful' && bothActiveToday) { skip('both_active_today'); continue; }

    // budget: this person's sends in the last day and week, across every channel
    const mine = history.filter(h => h.audience === w && /^sent/.test(String(h.status)) && h.sent_at && !isNaN(Date.parse(h.sent_at)))
      .map(h => Date.parse(h.sent_at)).sort((a, b) => a - b);
    const inDay = mine.filter(t => now - t < DAY_MS), inWeek = mine.filter(t => now - t < 7 * DAY_MS);
    let earliest = now, budgetReason = '';
    if (tier !== 'earned') {
      if (inDay.length >= MAX_PER_DAY) { earliest = Math.max(earliest, inDay[inDay.length - MAX_PER_DAY] + DAY_MS); budgetReason = 'budget_day'; }
      if (inWeek.length >= MAX_PER_WEEK) { earliest = Math.max(earliest, inWeek[inWeek.length - MAX_PER_WEEK] + 7 * DAY_MS); budgetReason = 'budget_week'; }
    }
    if (earliest - now > MAX_DEFER_MS) { skip(budgetReason + '_too_far'); continue; }
    const at = nextWindow(r.tz, new Date(earliest));
    const later = at.getTime() - now > 1000; // even a short wait is a wait (the demo clock makes a day 2 minutes)
    out.push({ ...r, decision: later ? 'send_at' : 'send_now', send_at: later ? at.toISOString() : '',
      reason: later ? (budgetReason || 'quiet_hours') : '', budget: { day: inDay.length, week: inWeek.length } });
  }
}
return out.map(json => ({ json }));
