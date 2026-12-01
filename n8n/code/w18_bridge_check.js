// W18 · node "Bridge check"  (Code node, Mode: Run Once for Each Item) — after the watch-party Webhook.
// Input: the extension's watch_party_ended event (mocked in the demo until Soultied adds it):
//   { party_id, ended_at, duration_min, has_shared_place, participants: [{ user_id | anon_id, has_account, name, email, consent_email, timezone, country }] }
// Output: whether this pair qualifies, who we may email, and a stable key for the pair.
const b = $json.body || {};
const ps = Array.isArray(b.participants) ? b.participants : [];
const reasons = [];
if ((Number(b.duration_min) || 0) < 20) reasons.push('shorter than 20 minutes, so a test rather than a movie night');
if (ps.length !== 2) reasons.push('not exactly 2 people (group watch parties are skipped)');
if (b.has_shared_place === true || String(b.has_shared_place).toLowerCase() === 'true') reasons.push('this pair already has a place');
const ids = ps.map(p => String(p.user_id || p.anon_id || '')).filter(Boolean).sort();
if (ids.length !== ps.length) reasons.push('a participant has no id');
// a short, stable key for the pair (Telegram button data and msg_ids must stay under 64 bytes)
let hsh = 2166136261; for (const ch of ids.join('|')) { hsh ^= ch.charCodeAt(0); hsh = Math.imul(hsh, 16777619) >>> 0; }
const pair_key = 'wp_' + hsh.toString(36);
// only signed-up people who said yes to email; anonymous extension users only ever see the in-extension card
const reachable = ps.filter(p => p.has_account && p.email && (p.consent_email === true || String(p.consent_email).toLowerCase() === 'true'));
return {
  json: {
    eligible: reasons.length === 0, reasons, pair_key, party_id: String(b.party_id || ''),
    in_extension_card: reasons.length === 0, // shown to both at the end of the movie, once the product adds the card
    reachable, email_candidates: reachable.length,
  },
};
