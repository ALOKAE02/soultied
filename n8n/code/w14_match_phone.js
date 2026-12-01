// W14 · node "Match phone"  (Code node, Mode: Run Once for All Items) — after "All places" (every `places` row).
// Finds the room whose builder or partner phone matches the number Telegram just shared (their own, verified by Telegram).
// Compares the last 10 digits, so "+91 98765 43210", "919876543210" and "09876543210" all match.
// Output: the matched `places` row plus _who (who to write to), or a not-found item.
const s = $('Parse button').first().json;
const tail = v => String(v ?? '').replace(/\D/g, '').slice(-10);
const want = tail(s.phone);
let hit = null;
for (const { json: r } of $input.all()) {
  if (!r.place_id || want.length < 8) continue;
  for (const role of ['builder', 'partner']) {
    if (tail(r[role + '_phone']) === want) {
      // the most recently updated room wins if one number signed up twice
      if (!hit || String(r.updated_at) > String(hit.row.updated_at)) hit = { row: r, role };
    }
  }
}
if (!hit) return [{ json: { matched: false, chat_id: s.chat_id, tg_first_name: s.tg_first_name } }];
return [{ json: { ...hit.row, matched: true, _who: { place_id: hit.row.place_id, role: hit.role, chat_id: s.chat_id, tg_first_name: s.tg_first_name } } }];
