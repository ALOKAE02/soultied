// W17 · node "Public view"  (Code node, Mode: Run Once for Each Item) — after "Find place".
// Turns a `places` row into the small, safe summary each browser needs to stay in sync with the other person.
// Never returns emails, phone numbers, Telegram chats or internal flags.
const r = $json || {};
if (!r.place_id) return { json: { ok: false, found: false } };
const person = role => r[role + '_user_id'] ? {
  user_id: r[role + '_user_id'], name: r[role + '_name'] || '', country: r[role + '_country'] || '', timezone: r[role + '_tz'] || '',
  letter_answer: r[role + '_letter_answer'] || '', letter_date: String(r[role + '_letter_date'] || '').replace(/^'/, ''),
} : null;
return {
  json: {
    ok: true, found: true, place_id: r.place_id, status: r.status || '',
    partner_name: r.partner_name || '',
    builder: person('builder'),
    partner: r.partner_joined_at ? person('partner') : null,
    partner_joined_at: r.partner_joined_at || '',
    invite_shared_at: r.invite_shared_at || '',
    plus_status: r.plus_status || '', trial_until: r.trial_until || '',
  },
};
