// W0 · node "Merge state"  (Code node, Mode: Run Once for Each Item)
// Input $json = the existing `places` row from "Get place" (or {} for a new place).
// Reads the event from the "Validate" node. Output = the full new `places` row to upsert.
// Settings: CLOCK_SPEED (1 = real time; 720 = 6 h passes in 30 s for the video).
// ---- settings (n8n Cloud blocks $env). Edit the values here, or create n8n Variables with the same
// names (Overview → Variables, if your plan has it) and they win over these. Keep this block identical in every node.
const ENV = { DRY_RUN: 'true', DRY_RUN_EMAIL: 'true', TEST_INBOX: 'you@example.com', CLOCK_SPEED: '720', QUIET_HOURS_OFF: 'true',
  SITE_URL: 'https://alokae02.github.io/soultied', RESEND_FROM: 'Soultied <onboarding@resend.dev>', TELEGRAM_APPROVERS: '' };
for (const k of Object.keys(ENV)) { try { const v = $vars[k]; if (v !== undefined && v !== null && v !== '') ENV[k] = String(v); } catch { /* no Variables */ } }
// ----
const ev = $('Validate').item.json;
const SPEED = Number(ENV.CLOCK_SPEED || 1);
const H = 3600e3 / SPEED; // one "hour" on the demo clock
const old = $json && $json.place_id ? $json : {};
const row = { ...old };
delete row.row_number; // Google Sheets adds this when reading; it is not a column
const flags = (() => { try { return JSON.parse(old.offer_flags || '{}'); } catch { return {}; } })();
const num = v => Number(v || 0);
const t = Date.parse(ev.at);

// new place: stable A/B cohort from a hash of place_id (A = curiosity invite, B = offer-led invite)
if (!old.place_id) {
  let h = 0; for (const c of ev.place_id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  Object.assign(row, { place_id: ev.place_id, status: 'created', source: ev.source, channel: ev.channel,
    ref: ev.props.ref || '', cohort: h % 2 ? 'B' : 'A', nudges_sent: 0, limit_hits: 0, created_at: ev.at });
}

// who sent it
const role = ev.event === 'partner_joined' || ev.user_id === old.partner_user_id || ev.props.role === 'partner' ? 'partner' : 'builder';
const p = role === 'partner' ? 'partner_' : 'builder_';
// a preferences click carries no profile, so it must not overwrite the person's details
if (ev.event !== 'prefs_changed') {
  row[p + 'user_id'] = ev.user_id;
  if (ev.props.name) row[p + 'name'] = ev.props.name;
  if (ev.props.email) row[p + 'email'] = ev.props.email;
  if (ev.country) row[p + 'country'] = ev.country;
  row[p + 'tz'] = ev.timezone;
  if (ev.props.device) row[p + 'device'] = ev.props.device;
  if (ev.props.phone) row[p + 'phone'] = "'" + ev.props.phone; // leading apostrophe keeps the + (Sheets would read it as a number)
  if ('telegram_ok' in ev.props) row[p + 'telegram_ok'] = !!ev.props.telegram_ok;
  if (role === 'builder') { row.consent_email = ev.consent_email; row.consent_push = ev.consent_push; }
  else { row.partner_consent_email = ev.consent_email; row.partner_consent_push = ev.consent_push; }
  if (ev.tz_flag) row.tz_flag = true;
}

// S3 seat-risk score: a tiny logistic model (weights trained on mock data; shows the mechanism, not accuracy)
function risk(r, hoursSinceInvite = 0) {
  const W = { bias: -0.3, producthunt: 0.9, search: 0.4, instagram: 0.3, reddit: 0, direct: -0.4, invite: -0.6, referral: -0.5,
    phone: 0.25, laptop: -0.3, crossCountry: 0.45, perHour: 0.02, letterToday: -0.5 };
  let z = W.bias + (W[r.source] ?? 0.2) + (W[r.builder_device] ?? 0);
  z += r.partner_country && r.partner_country !== r.builder_country ? W.crossCountry : 0.2; // unknown partner country: mild
  z += W.perHour * Math.min(hoursSinceInvite, 72);
  if (r.builder_letter_at && Date.now() - Date.parse(r.builder_letter_at) < 24 * 3600e3) z += W.letterToday;
  return Math.round(1000 / (1 + Math.exp(-z))) / 1000;
}

switch (ev.event) {
  case 'place_created':
    row.created_at = row.created_at || ev.at;
    if (ev.props.partner_name) row.partner_name = ev.props.partner_name;
    if (ev.props.line) row.builder_line = ev.props.line;
    row.risk_score = risk(row);
    break;
  case 'invite_shared':
    if (!old.invite_shared_at) {
      row.invite_shared_at = ev.at;
      row.gift_deadline = new Date(t + 48 * H).toISOString();
      if (!row.partner_joined_at) {
        row.status = 'invite_shared';
        row.next_action = 'nudge_1';
        row.next_action_at = new Date(t + 6 * H).toISOString();
      }
      row.risk_score = risk(row);
    }
    break;
  case 'partner_joined':
    if (!old.partner_joined_at) {
      row.partner_joined_at = ev.at;
      if (row.invite_shared_at) row.hours_to_seat = Math.round((t - Date.parse(row.invite_shared_at)) / H * 100) / 100;
      row.status = 'seated';
      row.next_action = ''; row.next_action_at = ''; // cancels every remaining seat nudge
      if (row.hours_to_seat !== undefined && row.hours_to_seat <= 48 && !flags.trial_issued) flags.trial_pending = true;
      flags.welcome_due = true;
    }
    break;
  case 'letter_opened': {
    row[p + 'letter_at'] = ev.at;
    // the latest answer, so the other person's browser can show it (W17 Place sync)
    if (ev.props.answer) { row[p + 'letter_answer'] = ev.props.answer; row[p + 'letter_date'] = "'" + (ev.props.letter_date || ev.at.slice(0, 10)); }
    const a = Date.parse(row.builder_letter_at || 0), b = Date.parse(row.partner_letter_at || 0);
    if (a && b && Math.abs(a - b) <= 3 * 24 * H) {
      row.last_letter_both_at = ev.at;
      if (row.status === 'seated') row.status = 'first_week';
      const days = (t - Date.parse(row.partner_joined_at || ev.at)) / (24 * H);
      if (row.status === 'first_week' && days >= 7 && days <= 14) row.status = 'habit';
      if (row.status === 'quiet') row.status = 'won_back';
    }
    break;
  }
  case 'movie_night_started': {
    const m = ev.at.slice(0, 7);
    row.movie_nights_month = row.movie_month === m ? num(row.movie_nights_month) + 1 : 1;
    row.movie_month = m;
    if (ev.props.movie_nights_month) row.movie_nights_month = ev.props.movie_nights_month;
    break;
  }
  case 'limit_reached':
    row.limit_hits = num(row.limit_hits) + 1;
    break;
  case 'plus_started':
    row.plus_status = 'plus';
    row.status = 'plus';
    break;
  case 'prefs_changed': {
    // from the "Fewer messages" / "Stop all" links: S2 reads this before every send
    const level = ['all', 'fewer', 'stop'].includes(ev.props.level) ? ev.props.level : 'all';
    row[p + 'msg_level'] = level;
    row[p + 'msg_level_at'] = ev.at;
    break;
  }
  case 'went_quiet':
    if (!['plus', 'lost'].includes(row.status)) row.status = 'quiet';
    break;
}

row.offer_flags = JSON.stringify(flags);
row.last_event = ev.event;
row.last_event_at = ev.at;
row.updated_at = new Date().toISOString();
return { json: row };
