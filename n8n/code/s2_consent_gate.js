// S2 · Consent and quiet-hours gate  (Code node in Deliver and W14, Mode: Run Once for All Items, because it returns one item per recipient)
// Input $json: { place: <places row>, audience: 'builder'|'partner'|'both', type: <message type>, message: {...} }
// Output: one item per recipient = the message + { who, email, name, tz, decision: 'send_now'|'send_at'|'skip', send_at, reason }
// Settings: QUIET_HOURS_OFF=true skips the 9 AM to 9:30 PM rule (only for recording the demo at night).
// Caps: callers pass `place` as it was BEFORE this message (nudges_sent, offer_flags.sent), so n already sent
// means this one is number n+1 and is allowed while n < cap.
// ---- settings (n8n Cloud blocks $env). Edit the values here, or create n8n Variables with the same
// names (Overview → Variables, if your plan has it) and they win over these. Keep this block identical in every node.
const ENV = { DRY_RUN: 'true', DRY_RUN_EMAIL: 'true', TEST_INBOX: 'you@example.com', CLOCK_SPEED: '720', QUIET_HOURS_OFF: 'true',
  SITE_URL: 'https://alokae02.github.io/soultied', RESEND_FROM: 'Soultied <onboarding@resend.dev>', TELEGRAM_APPROVERS: '' };
for (const k of Object.keys(ENV)) { try { const v = $vars[k]; if (v !== undefined && v !== null && v !== '') ENV[k] = String(v); } catch { /* no Variables */ } }
// ----
const CAPS = { seat_nudge: 3, seat_rescue: 1, quiet_nudge: 1, one_sided: 1, win_back: 1, date_night: 1, bonus_night: 1 };
const toBool = v => v === true || String(v).toLowerCase() === 'true';
const SEATED = ['seated', 'first_week', 'habit', 'active', 'trial', 'plus', 'quiet', 'won_back'];
const out = [];
for (const input of $input.all().map(i => i.json)) {
const { place, audience, type, message = {} } = input;
const flags = (() => { try { return JSON.parse(place.offer_flags || '{}'); } catch { return {}; } })();
const sent = { ...(flags.sent || {}) };
if (type === 'seat_nudge' || type === 'seat_rescue') sent.seat_nudge = Number(place.nudges_sent || 0);

function localMinutes(date, tz) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const h = +parts.find(p => p.type === 'hour').value, m = +parts.find(p => p.type === 'minute').value;
  return h * 60 + m;
}
function nextWindow(tz, now = new Date()) {
  const START = 9 * 60, END = 21 * 60 + 30;
  const mins = localMinutes(now, tz);
  if (ENV.QUIET_HOURS_OFF === 'true' || (mins >= START && mins <= END)) return null;
  const wait = mins < START ? START - mins : 24 * 60 - mins + START;
  return new Date(now.getTime() + wait * 60e3).toISOString();
}

const who = audience === 'both' ? ['builder', 'partner'] : [audience];
for (const w of who) {
  const pre = w + '_';
  const consent = w === 'builder' ? toBool(place.consent_email) : toBool(place.partner_consent_email);
  const r = { ...message, brand_check: input.brand_check || 'pass', place_id: place.place_id, who: w, email: place[pre + 'email'] || '', name: place[pre + 'name'] || '', tz: place[pre + 'tz'] || 'Asia/Kolkata', type };
  if (w === 'partner' && !SEATED.includes(place.status)) out.push({ ...r, decision: 'skip', reason: 'partner_not_seated' });
  else if (!consent) out.push({ ...r, decision: 'skip', reason: 'skipped_no_consent' });
  else if (!r.email) out.push({ ...r, decision: 'skip', reason: 'no_email' });
  else if (CAPS[type] !== undefined && (sent[type] || 0) >= CAPS[type]) out.push({ ...r, decision: 'skip', reason: 'cap_reached' });
  else {
    const at = nextWindow(r.tz);
    out.push({ ...r, decision: at ? 'send_at' : 'send_now', send_at: at || '', reason: at ? 'quiet_hours' : '' });
  }
}
}
return out.map(json => ({ json }));
