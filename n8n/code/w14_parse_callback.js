// W14 · node "Parse button"  (Code node, Mode: Run Once for Each Item) — after the Telegram Trigger.
// Handles button presses (callback_query "approve:<msg_id>") and edited text replies ("edit <msg_id>: new text").
// Settings: TELEGRAM_APPROVERS = comma-separated Telegram user ids allowed to approve.
// ---- settings (n8n Cloud blocks $env). Edit the values here, or create n8n Variables with the same
// names (Overview → Variables, if your plan has it) and they win over these. Keep this block identical in every node.
const ENV = { DRY_RUN: 'true', DRY_RUN_EMAIL: 'true', TEST_INBOX: 'you@example.com', CLOCK_SPEED: '720', QUIET_HOURS_OFF: 'true',
  SITE_URL: 'https://alokae02.github.io/soultied', RESEND_FROM: 'Soultied <onboarding@resend.dev>', TELEGRAM_APPROVERS: '' };
for (const k of Object.keys(ENV)) { try { const v = $vars[k]; if (v !== undefined && v !== null && v !== '') ENV[k] = String(v); } catch { /* no Variables */ } }
// ----
const allowed = String(ENV.TELEGRAM_APPROVERS || '').split(',').map(s => s.trim()).filter(Boolean);
const cq = $json.callback_query;
const msg = $json.message;
// a couple member tapped their personal Start link on the site: "/start <place_id>-b" (builder) or "-p" (partner)
const start = !cq && String(msg?.text || '').match(/^\/start\s+([A-Za-z0-9_]{3,60})-(b|p)\s*$/);
if (start) {
  return { json: { allowed: true, action: 'start', place_id: start[1], role: start[2] === 'p' ? 'partner' : 'builder',
    chat_id: String(msg.chat.id), tg_first_name: msg.from?.first_name || '', approved_at: new Date().toISOString() } };
}
// plain "/start" (Telegram Web often drops the link's id): the bot asks them to share their number
if (!cq && /^\/start\s*$/.test(String(msg?.text || ''))) {
  return { json: { allowed: true, action: 'hello', chat_id: String(msg.chat.id), tg_first_name: msg.from?.first_name || '', approved_at: new Date().toISOString() } };
}
// they tapped "Share my number": only accept their OWN contact card, so nobody can look up someone else's room
if (!cq && msg?.contact) {
  const own = String(msg.contact.user_id || '') === String(msg.from?.id || '');
  return { json: { allowed: true, action: own ? 'contact' : 'contact_other', phone: String(msg.contact.phone_number || ''),
    chat_id: String(msg.chat.id), tg_first_name: msg.from?.first_name || '', approved_at: new Date().toISOString() } };
}
const from = cq ? cq.from : msg?.from;
const ok = from && allowed.includes(String(from.id));
let action = 'ignore', msg_id = '', text = '';
if (cq) {
  [action, msg_id] = String(cq.data || '').split(/:(.+)/);
} else if (msg?.text) {
  const m = msg.text.match(/^edit\s+(\S+?):\s*([\s\S]+)/i);
  if (m) { action = 'edit'; msg_id = m[1]; text = m[2].trim(); }
}
return {
  json: {
    allowed: !!ok,
    action: ok ? action : 'not_allowed',
    msg_id,
    edited_text: text,
    approver: from ? (from.username || String(from.id)) : '',
    approved_at: new Date().toISOString(),
    callback_query_id: cq?.id || '',
    chat_id: cq?.message?.chat?.id || msg?.chat?.id || '',
  },
};
