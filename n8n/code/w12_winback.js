// W12 · node "Win-back"  (Code node, Mode: Run Once for Each Item) — on went_quiet. One message to both, then stop for good.
// Input $json: { event, place } from W0, or { place } from W8.
const r = $json.place || $json;
const flags = (() => { try { return JSON.parse(r.offer_flags || '{}'); } catch { return {}; } })();
if (flags.sent?.win_back) return { json: { skip: true, reason: 'win-back already sent once' } };
const last = $json.event?.props?.last_shared_moment || (r.last_letter_both_at ? 'your last letter together' : 'moving in');
const days = r.last_letter_both_at ? Math.max(1, Math.round((Date.parse(r.last_letter_both_at) - Date.parse(r.partner_joined_at || r.created_at)) / 864e5)) : 0;
const text = days > 1
  ? `Your ${days}-day fire went out, but Biscuit kept the couch warm. Your place is just as you left it, right down to ${last}. Today's letter is a short one, if you'd like to come back together.`
  : `Biscuit kept the couch warm since ${last}. Your place is just as you left it. Today's letter is a short one, if you'd like to come back together.`;
flags.sent = { ...(flags.sent || {}), win_back: 1 };
return {
  json: {
    place: r, audience: 'both', type: 'win_back',
    message: { place_id: r.place_id, workflow: 'W12', step: 'win_back', subject: 'Biscuit kept the couch warm', text, channel: 'email' },
    update: { place_id: r.place_id, offer_flags: JSON.stringify(flags), status: 'quiet' },
  },
};
