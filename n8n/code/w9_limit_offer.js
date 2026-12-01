// W9 · node "Limit offer"  (Code node, Mode: Run Once for Each Item) — on limit_reached.
// Input $json: { event, place } as handed over by W0's "Route payload" node.
// Output: { skip } or { codes_needed[], message, audience, update }.
// ---- settings (n8n Cloud blocks $env). Edit the values here, or create n8n Variables with the same
// names (Overview → Variables, if your plan has it) and they win over these. Keep this block identical in every node.
const ENV = { DRY_RUN: 'true', DRY_RUN_EMAIL: 'true', TEST_INBOX: 'you@example.com', CLOCK_SPEED: '720', QUIET_HOURS_OFF: 'true',
  SITE_URL: 'https://alokae02.github.io/soultied', RESEND_FROM: 'Soultied <onboarding@resend.dev>', TELEGRAM_APPROVERS: '' };
for (const k of Object.keys(ENV)) { try { const v = $vars[k]; if (v !== undefined && v !== null && v !== '') ENV[k] = String(v); } catch { /* no Variables */ } }
// ----
const r = $json.place || $json;
const ev = $json.event || {};
const feature = ev.props?.feature || 'movie_night';
const now = Date.now();
const flags = (() => { try { return JSON.parse(r.offer_flags || '{}'); } catch { return {}; } })();
const trialOn = r.plus_status === 'trial' && Date.parse(r.trial_until || 0) > now;
if (r.plus_status === 'plus' || trialOn) return { json: { skip: true, reason: 'on Plus or in the trial' } };

const IN = (r.builder_country || ev.country) === 'IN';
const P = IN ? { c: '₹', y: '1,199', yHw: '899', m: '149', mHw: '99' } : { c: '$', y: '29.99', yHw: '22.49', m: '3.99', mHw: '2.99' };
const hwOpen = !flags.hw_until || Date.parse(flags.hw_until) > now;
const firstEver = !flags.bonus_night_issued && feature === 'movie_night';
const codes = [];
let text;
const priceLine = hwOpen
  ? `If you'd like every night: your housewarming price is ${P.c}${P.yHw} for your first year of Plus (usually ${P.c}${P.y}), or ${P.c}${P.mHw} for your first month (usually ${P.c}${P.m}). One of you pays, you both get it. Full refund within 7 days if it's not for you.`
  : `Plus is ${P.c}${P.y} a year (about ${P.c}${IN ? '100' : '2.50'} a month) or ${P.c}${P.m} a month. One of you pays, you both get it. Full refund within 7 days if it's not for you.`;

if (firstEver) {
  codes.push('bonus_night');
  if (hwOpen) codes.push('housewarming');
  flags.bonus_night_issued = true;
  text = `You two used all 3 movie nights this month. Tonight's is on us: {{BONUS_NIGHT}}\n\n${priceLine}${hwOpen ? '\n\nHousewarming code: {{HOUSEWARMING}}' : ''}`;
} else {
  if (hwOpen && !flags.hw_code_sent) codes.push('housewarming');
  const what = feature === 'movie_night' ? 'all 3 movie nights this month' : feature === 'escape_room' ? 'the free escape room' : 'the free games';
  text = `You two have been through ${what}. ${priceLine}${codes.length ? '\n\nHousewarming code: {{HOUSEWARMING}}' : ''}`;
}
if (codes.includes('housewarming')) { flags.hw_code_sent = true; flags.hw_until = flags.hw_until || new Date(now + 14 * 864e5).toISOString(); }

// "both present" can't be read from one event: send to both only if both were active in the last 48 h
const SPEED = Number(ENV.CLOCK_SPEED || 1);
const recent = t => t && now - Date.parse(t) < 48 * 3600e3 / SPEED;
const audience = recent(r.builder_letter_at) && recent(r.partner_letter_at) ? 'both' : (r.partner_user_id === ev.user_id ? 'partner' : 'builder');

return {
  json: {
    skip: false, place: r, codes_needed: codes, audience, type: firstEver ? 'bonus_night' : 'limit_offer',
    message: { place_id: r.place_id, workflow: 'W9', step: `limit_${r.limit_hits || 1}`, subject: firstEver ? "Tonight's movie is on us" : 'Every night, if you like', text, channel: 'email' },
    update: { place_id: r.place_id, offer_flags: JSON.stringify(flags) },
  },
};
