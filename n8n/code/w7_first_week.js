// W7 · node "First-week plan"  (Code node, Mode: Run Once for Each Item) — runs right after W6.
// Input $json: { event, place } (or a bare `places` row). Output: two messages, one per person in their own local times, + an .ics.
// Looks for evening slots where BOTH are between 7 PM and 11 PM local, checking the real date (DST-safe).
// ---- settings (n8n Cloud blocks $env). Edit the values here, or create n8n Variables with the same
// names (Overview → Variables, if your plan has it) and they win over these. Keep this block identical in every node.
const ENV = { DRY_RUN: 'true', DRY_RUN_EMAIL: 'true', TEST_INBOX: 'you@example.com', CLOCK_SPEED: '720', QUIET_HOURS_OFF: 'true',
  SITE_URL: 'https://alokae02.github.io/soultied', RESEND_FROM: 'Soultied <onboarding@resend.dev>', TELEGRAM_APPROVERS: '' };
for (const k of Object.keys(ENV)) { try { const v = $vars[k]; if (v !== undefined && v !== null && v !== '') ENV[k] = String(v); } catch { /* no Variables */ } }
// ----
const r = $json.place || $json;
const tzA = r.builder_tz || 'Asia/Kolkata', tzB = r.partner_tz || tzA;
const first = n => String(n || '').trim().split(/\s+/)[0];
const hourIn = (d, tz) => +new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(d);
const fmt = (d, tz) => new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', hour: 'numeric', minute: '2-digit' }).format(d);
const city = tz => tz.split('/').pop().replace(/_/g, ' ').replace('Kolkata', 'Delhi');

// scan hourly from tomorrow for 7 days; score 0 = both inside 7-11 PM; otherwise distance from it
const start = new Date(); start.setUTCMinutes(0, 0, 0); start.setUTCHours(start.getUTCHours() + 12);
const dist = h => (h >= 19 && h <= 22 ? 0 : h < 19 ? 19 - h : h - 22);
const awake = h => h >= 8 && h <= 23;
let best = null;
for (let i = 0; i < 24 * 7; i++) {
  const d = new Date(start.getTime() + i * 3600e3);
  const ha = hourIn(d, tzA), hb = hourIn(d, tzB);
  if (!awake(ha) || !awake(hb)) continue;
  const score = dist(ha) + dist(hb);
  // prefer day 2-3 for the first movie night (uses one of the 3 free nights)
  const dayBonus = i >= 24 && i < 72 ? -0.5 : 0;
  if (!best || score + dayBonus < best.score) best = { d, score: score + dayBonus };
}
const movie = best.d;
const plan = (tz, me, them) => `Your first week, planned for ${first(me)} and ${first(them)}:

Day 0 · tonight: open your first letter together.
Day 1 · a 2-player game (Two truths and a wish is a good start).
Movie night · ${fmt(movie, tz)} your time${tz !== (tz === tzA ? tzB : tzA) ? ` (${fmt(movie, tz === tzA ? tzB : tzA)} in ${city(tz === tzA ? tzB : tzA)})` : ''}. Bring snacks; the couch is saved.
Day 5 · The Old Attic escape room.
Day 7 · pin a memory on the wall.`;

const stamp = d => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const end = new Date(movie.getTime() + 2 * 3600e3);
const ics = [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Soultied//First week//EN', 'BEGIN:VEVENT',
  `UID:${r.place_id}-movie1@soultied`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(movie)}`, `DTEND:${stamp(end)}`,
  `SUMMARY:Movie night with ${first(r.builder_name)} & ${first(r.partner_name)}`,
  `DESCRIPTION:Your first movie night on the couch. ${(ENV.SITE_URL || 'https://alokae02.github.io/soultied')}/`, 'END:VEVENT', 'END:VCALENDAR',
].join('\r\n');

const base = { place_id: r.place_id, workflow: 'W7', subject: 'Your first week, planned', channel: 'email', ics };
return {
  json: {
    place: r,
    movie_night_utc: movie.toISOString(),
    both_in_window: best.score <= 0,
    messages: {
      builder: { ...base, step: 'plan_builder', text: plan(tzA, r.builder_name, r.partner_name) },
      partner: { ...base, step: 'plan_partner', text: plan(tzB, r.partner_name, r.builder_name) },
    },
  },
};
