// W0 · node "Validate"  (Code node, Mode: Run Once for Each Item)
// Input: the Webhook node output. Output: a clean event + dedupe_key, or valid:false with reasons.
const EVENTS = ['signed_up', 'place_created', 'invite_shared', 'partner_joined', 'letter_opened',
  'movie_night_started', 'limit_reached', 'plus_started', 'went_quiet', 'prefs_changed'];
const REQUIRED = ['event', 'at', 'place_id', 'user_id', 'country', 'timezone', 'source', 'channel', 'consent'];
const COUNTRY_TZ = { IN: 'Asia/Kolkata', CA: 'America/Toronto', US: 'America/New_York', GB: 'Europe/London',
  AU: 'Australia/Sydney', DE: 'Europe/Berlin', IE: 'Europe/Dublin', NL: 'Europe/Amsterdam', AE: 'Asia/Dubai',
  SG: 'Asia/Singapore', NZ: 'Pacific/Auckland', FR: 'Europe/Paris' };

const b = $json.body || {};
const errors = [];
for (const k of REQUIRED) if (!(k in b)) errors.push(`missing ${k}`);
if (b.event && !EVENTS.includes(b.event)) errors.push(`unknown event ${b.event}`);
if (b.at && isNaN(Date.parse(b.at))) errors.push('at is not ISO time');

// fill gaps: a missing or invalid time zone falls back to the country's main zone
let tz = b.timezone || '';
let tz_flag = false;
try { if (!tz) throw 0; new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(); }
catch { tz = COUNTRY_TZ[b.country] || 'Asia/Kolkata'; tz_flag = true; }

const toBool = v => v === true || String(v).toLowerCase() === 'true';
return {
  json: {
    valid: errors.length === 0,
    errors,
    event: b.event,
    at: b.at ? new Date(b.at).toISOString() : null,
    place_id: b.place_id,
    user_id: b.user_id,
    country: b.country || '',
    timezone: tz,
    tz_flag,
    source: b.source || 'direct',
    channel: b.channel || 'web',
    consent_email: toBool(b.consent?.email),
    consent_push: toBool(b.consent?.push),
    props: b.props || {},
    // there is no event id in the schema, and letter_opened repeats daily, so key on place + event + time
    dedupe_key: `${b.place_id}|${b.event}|${b.at}`,
    raw_json: JSON.stringify(b),
  },
};
