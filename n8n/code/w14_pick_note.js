// W14 · node "Pick note"  (Code node, Mode: Run Once for Each Item) — after the Gemini call.
// Uses Gemini's note only if it parses and passes the hard brand rules; otherwise the written fallback.
// Output: the note to send, plus the place update and outbox row.
const base = $('Welcome note prompt').item.json;
const BANNED = ['unlock', 'limited time', 'hurry', 'act now', 'last chance', "don't miss", 'premium engagement', 'revolution'];
let note = '', source = 'fallback';
try {
  const j = JSON.parse(($json.candidates?.[0]?.content?.parts?.[0]?.text || '').trim());
  const t = String(j.note || '').trim();
  const bad = BANNED.some(w => t.toLowerCase().includes(w)) || /!{2,}/.test(t) || t.length < 40 || t.length > 600;
  if (!bad) { note = t; source = 'gemini'; }
} catch { /* fallback */ }
if (!note) note = base.fallback;
if (!base.wants_it) { note = "You're connected. We'll only write to you here about your place, and you can stop it any time by blocking the bot."; source = 'minimal'; }
else if (base.invite_link) note += `\n\nSend ${base.partner_first} this, from your own chat:\n${base.invite_link}`;
return {
  json: {
    chat_id: base.chat_id,
    note,
    update: { place_id: base.place_id, [base.role + '_tg_chat']: base.chat_id },
    outbox_row: { msg_id: [base.place_id, 'W14', 'tg_welcome', base.role].join(':'), place_id: base.place_id, workflow: 'W14', audience: base.role,
      channel: 'telegram', draft: note.slice(0, 1000), brand_check: source === 'gemini' ? 'pass' : source, status: 'sent', approver: 'user_started_bot',
      approved_at: '', reason: 'user tapped Start link', sent_at: new Date().toISOString() },
  },
};
