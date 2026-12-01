// W14 · node "Welcome note prompt"  (Code node, Mode: Run Once for Each Item) — after "Find place" or "Match phone".
// Builds the Telegram welcome from fixed, factual templates. No AI here: a welcome must never invent anything,
// and it stays warm without pushing on feelings. Output: who to write to, the note, the room picture.
// ---- settings (n8n Cloud blocks $env). Edit the values here, or create n8n Variables with the same
// names (Overview → Variables, if your plan has it) and they win over these. Keep this block identical in every node.
const ENV = { DRY_RUN: 'true', DRY_RUN_EMAIL: 'true', TEST_INBOX: 'you@example.com', CLOCK_SPEED: '720', QUIET_HOURS_OFF: 'true',
  SITE_URL: 'https://alokae02.github.io/soultied', RESEND_FROM: 'Soultied <onboarding@resend.dev>', TELEGRAM_APPROVERS: '' };
for (const k of Object.keys(ENV)) { try { const v = $vars[k]; if (v !== undefined && v !== null && v !== '') ENV[k] = String(v); } catch { /* no Variables */ } }
// ----
// who to write to: from the Start link ("Parse button") or from a phone match ("Match phone" adds _who)
const r = $json || {};
const s = r._who || $('Parse button').item.json;
const first = n => String(n || '').trim().split(/\s+/)[0];
const role = s.role, other = role === 'builder' ? 'partner' : 'builder';
const me = first(r[role + '_name']) || s.tg_first_name || 'there';
const them = first(r[other + '_name'] || r.partner_name) || 'your person';
const tz = r[role + '_tz'] || 'Asia/Kolkata';
const found = !!r.place_id;
const seated = !!r.partner_joined_at;
const giftOpen = !seated && r.gift_deadline && Date.parse(r.gift_deadline) > Date.now();
const deadline = giftOpen ? new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', hour: 'numeric', minute: '2-digit' }).format(new Date(r.gift_deadline)) : '';
const wantsIt = String(r[role + '_telegram_ok'] ?? 'true').toLowerCase() !== 'false';
const inviteLink = role === 'builder' && !seated && found
  ? `${ENV.SITE_URL}/?join=${encodeURIComponent(r.place_id)}&from=${encodeURIComponent(me)}&pn=${encodeURIComponent(them)}&src=telegram` : '';

let note;
if (!found) note = `Welcome to Soultied, ${me}. You're connected here, and we'll only write about your room.`;
else if (seated) note = `Welcome home, ${me}. You and ${them} are both in your little room now. Today's letter is there whenever you'd like to open it.`;
else if (role === 'partner') note = `Welcome, ${me}. You're in the room with ${them} now. Today's letter is there whenever you'd like to open it.`;
else note = `Welcome to Soultied, ${me}. Your little room is ready, and ${them}'s seat is saved next to yours.${giftOpen ? ` If ${them} joins by ${deadline} your time, you both get 2 weeks of Plus.` : ''}`;

return {
  json: {
    found, wants_it: wantsIt, place_id: s.place_id, role, chat_id: s.chat_id, fallback: note,
    invite_link: inviteLink, partner_first: them,
    image_url: `${ENV.SITE_URL}/img/${seated || role === 'partner' ? 'room-together' : 'room-waiting'}.png`,
  },
};
