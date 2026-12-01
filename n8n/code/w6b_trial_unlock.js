// W6b · node "Trial check"  (Code node, Mode: Run Once for Each Item) — runs on every letter_opened.
// Input $json: { event, place } from W0. Output: { unlock: true|false, ... }.
// Plus is switched on only when BOTH people opened a letter within 3 days of each other.
// ---- settings (n8n Cloud blocks $env). Edit the values here, or create n8n Variables with the same
// names (Overview → Variables, if your plan has it) and they win over these. Keep this block identical in every node.
const ENV = { DRY_RUN: 'true', DRY_RUN_EMAIL: 'true', TEST_INBOX: 'you@example.com', CLOCK_SPEED: '720', QUIET_HOURS_OFF: 'true',
  SITE_URL: 'https://alokae02.github.io/soultied', RESEND_FROM: 'Soultied <onboarding@resend.dev>', TELEGRAM_APPROVERS: '' };
for (const k of Object.keys(ENV)) { try { const v = $vars[k]; if (v !== undefined && v !== null && v !== '') ENV[k] = String(v); } catch { /* no Variables */ } }
// ----
const r = $json.place || $json;
const SPEED = Number(ENV.CLOCK_SPEED || 1);
const DAY = 24 * 3600e3 / SPEED;
const flags = (() => { try { return JSON.parse(r.offer_flags || '{}'); } catch { return {}; } })();
const a = Date.parse(r.builder_letter_at || ''), b = Date.parse(r.partner_letter_at || '');
const both = a && b && Math.abs(a - b) <= 3 * DAY && r.builder_user_id && r.partner_user_id && r.builder_user_id !== r.partner_user_id;
const sameEmail = r.builder_email && r.builder_email.toLowerCase() === String(r.partner_email || '').toLowerCase();

if (!flags.trial_pending || flags.trial_issued || !both || sameEmail || r.plus_status === 'plus') {
  return { json: { unlock: false, reason: !flags.trial_pending ? 'no trial promised' : flags.trial_issued ? 'already issued' : sameEmail ? 'same email on both seats' : 'waiting for both letters' } };
}
const until = new Date(Date.now() + 14 * 864e5); // the trial is always 14 real days, even on the demo clock
const untilTxt = tz => new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'Asia/Kolkata', day: 'numeric', month: 'short' }).format(until);
flags.trial_pending = false;
flags.trial_issued = true;
return {
  json: {
    unlock: true,
    place: r,
    code_type: 'plus_trial',
    audience: 'both',
    type: 'trial_on',
    until: until.toISOString(),
    // {{PLUS_TRIAL}} is filled in after S4 reserves a code
    message: { place_id: r.place_id, workflow: 'W6', step: 'trial_on', subject: 'Plus is on for 2 weeks',
      text: `You both opened today's letter, so Plus is on for 2 weeks, until ${untilTxt(r.builder_tz)}. Every movie night, all the games, all 4 escape rooms.\n\nYour code: {{PLUS_TRIAL}} (add it under Us → Have a code?)`, channel: 'email' },
    update: { place_id: r.place_id, plus_status: 'trial', trial_until: until.toISOString(), offer_flags: JSON.stringify(flags) },
  },
};
