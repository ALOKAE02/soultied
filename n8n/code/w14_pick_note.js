// W14 · node "Pick note"  (Code node, Mode: Run Once for Each Item) — after "Welcome note prompt".
// Adds the invite link for a builder whose partner hasn't joined, and prepares the place update and outbox row.
// The note itself is a fixed template (see "Welcome note prompt"), so nothing in it can be invented.
const base = $('Welcome note prompt').item.json;
let note = base.fallback;
if (!base.wants_it) note = "You're connected. We'll only write to you here about your room, and you can stop any time by blocking the bot.";
else if (base.invite_link) note += `\n\nWhen you're ready, send ${base.partner_first} this from your own chat:\n${base.invite_link}`;
return {
  json: {
    chat_id: base.chat_id,
    note,
    image_url: base.image_url,
    update: { place_id: base.place_id, [base.role + '_tg_chat']: base.chat_id },
    outbox_row: { msg_id: [base.place_id, 'W14', 'tg_welcome', base.role].join(':'), place_id: base.place_id, workflow: 'W14', audience: base.role,
      channel: 'telegram', draft: note.slice(0, 1000), brand_check: 'template', status: 'sent', approver: 'user_started_bot',
      approved_at: '', reason: 'user tapped Start', sent_at: new Date().toISOString() },
  },
};
