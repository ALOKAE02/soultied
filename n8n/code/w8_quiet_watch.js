// W8 · node "Quiet watch"  (Code node, Mode: Run Once for All Items) — daily 6 PM IST.
// Input: every `places` row. Output: one item per action: one_sided prompt, quiet_nudge, or went_quiet.
// Never messages the quiet partner about being quiet.
// ---- settings (n8n Cloud blocks $env). Edit the values here, or create n8n Variables with the same
// names (Overview → Variables, if your plan has it) and they win over these. Keep this block identical in every node.
const ENV = { DRY_RUN: 'true', DRY_RUN_EMAIL: 'true', TEST_INBOX: 'you@example.com', CLOCK_SPEED: '720', QUIET_HOURS_OFF: 'true',
  SITE_URL: 'https://alokae02.github.io/soultied', RESEND_FROM: 'Soultied <onboarding@resend.dev>', TELEGRAM_APPROVERS: '' };
for (const k of Object.keys(ENV)) { try { const v = $vars[k]; if (v !== undefined && v !== null && v !== '') ENV[k] = String(v); } catch { /* no Variables */ } }
// ----
const SPEED = Number(ENV.CLOCK_SPEED || 1);
const DAY = 24 * 3600e3 / SPEED;
const now = Date.now();
const first = n => String(n || '').trim().split(/\s+/)[0];
const out = [];
for (const { json: r } of $input.all()) {
  if (!['seated', 'first_week', 'habit', 'active', 'won_back'].includes(r.status)) continue;
  const flags = (() => { try { return JSON.parse(r.offer_flags || '{}'); } catch { return {}; } })();
  const a = Date.parse(r.builder_letter_at || r.created_at || 0), b = Date.parse(r.partner_letter_at || r.partner_joined_at || 0);
  const ageA = (now - a) / DAY, ageB = (now - b) / DAY;
  const days = (now - Date.parse(r.partner_joined_at || r.created_at)) / DAY;

  // leading indicator: both opened a letter on day 1
  if (!flags.both_day1 && r.last_letter_both_at && Date.parse(r.last_letter_both_at) - Date.parse(r.partner_joined_at) <= 1.5 * DAY) {
    flags.both_day1 = true;
    out.push({ json: { action: 'mark', place: r, update: { place_id: r.place_id, offer_flags: JSON.stringify(flags) } } });
    continue;
  }
  // neither for 3 days in week 2, already nudged once 3+ days ago: hand over to the win-back
  if (flags.sent?.quiet_nudge && ageA > 3 && ageB > 3 && (now - Date.parse(flags.quiet_nudge_at)) / DAY > 3) {
    out.push({ json: { action: 'went_quiet', place: r, update: { place_id: r.place_id, status: 'quiet' } } });
    continue;
  }
  const bump = (type, extra = {}) => JSON.stringify({ ...flags, ...extra, sent: { ...(flags.sent || {}), [type]: (flags.sent?.[type] || 0) + 1 } });
  // neither for 3 days (week 2): one gentle nudge to both, tied to their last moment
  if (!flags.sent?.quiet_nudge && days >= 7 && ageA > 3 && ageB > 3) {
    out.push({ json: { action: 'quiet_nudge', place: r, audience: 'both', type: 'quiet_nudge',
      update: { place_id: r.place_id, offer_flags: bump('quiet_nudge', { quiet_nudge_at: new Date().toISOString() }) },
      message: { place_id: r.place_id, workflow: 'W8', step: 'quiet_nudge', subject: 'The couch kept your spot',
        text: `It's been a quiet few days in your place. Biscuit's curled up where you left off, and today's letter is a short one. Open it whenever you two have a minute.`, channel: 'email' } } });
    continue;
  }
  // one-sided: one active, the other not for 2 days -> prompt the active one only
  if (!flags.sent?.one_sided && ((ageA <= 1 && ageB > 2) || (ageB <= 1 && ageA > 2))) {
    const active = ageA <= 1 ? 'builder' : 'partner';
    const quietName = first(active === 'builder' ? r.partner_name : r.builder_name);
    out.push({ json: { action: 'one_sided', place: r, audience: active, type: 'one_sided',
      update: { place_id: r.place_id, offer_flags: bump('one_sided') },
      message: { place_id: r.place_id, workflow: 'W8', step: 'one_sided', subject: `Leave ${quietName} a note`,
        text: `Leave ${quietName} a note on the wall; it'll be there when they log in. Something small is plenty: what made you think of them today?`, channel: 'email' } } });
  }
}
return out;
