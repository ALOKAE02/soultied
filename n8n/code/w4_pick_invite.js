// W4 · node "Pick invite"  (Code node, Mode: Run Once for Each Item) — after the Gemini HTTP Request.
// Takes Gemini's one curated invite (or a written one if Gemini fails) and builds the email + forward card for Deliver.
// ---- settings (n8n Cloud blocks $env). Edit the values here, or create n8n Variables with the same
// names (Overview → Variables, if your plan has it) and they win over these. Keep this block identical in every node.
const ENV = { DRY_RUN: 'true', DRY_RUN_EMAIL: 'true', TEST_INBOX: 'you@example.com', CLOCK_SPEED: '720', QUIET_HOURS_OFF: 'true',
  SITE_URL: 'https://alokae02.github.io/soultied', RESEND_FROM: 'Soultied <onboarding@resend.dev>', TELEGRAM_APPROVERS: '' };
for (const k of Object.keys(ENV)) { try { const v = $vars[k]; if (v !== undefined && v !== null && v !== '') ENV[k] = String(v); } catch { /* no Variables */ } }
// ----
const base = $('Invite prompt').item.json;
const r = base.place;
const first = n => String(n || '').trim().split(/\s+/)[0];
const bn = first(r.builder_name), pn = first(r.partner_name);
const link = `${ENV.SITE_URL || 'https://alokae02.github.io/soultied'}/?join=${encodeURIComponent(r.place_id)}&from=${encodeURIComponent(bn)}&pn=${encodeURIComponent(pn)}&src=invite`;
let invite = '';
try {
  const j = JSON.parse(($json.candidates?.[0]?.content?.parts?.[0]?.text || '').trim());
  const t = String(j.message || j.options?.[0] || '').trim();
  if (t.length > 20 && t.length + 1 + link.length <= 300) invite = t; // the link must always fit whole
} catch { /* fall through to the written one */ }
if (!invite) {
  // the written backup: feeling first, a seat saved just for them, a little curiosity, one soft ask
  invite = `${pn}, it's not the same without you here. So I made us a little room, saved you the seat next to me by the fire, and left you a question. Come sit with me tonight?`;
}
const forward = `${invite} ${link}`;
const text = `Here's a note for ${pn}, written from what you told us. Send it yourself, from your own WhatsApp or messages: tap the button below, or copy it. We never message ${pn} ourselves.`;
return {
  json: {
    place: r,
    audience: 'builder',
    type: 'invite',
    message: { place_id: r.place_id, workflow: 'W4', step: 'invite', subject: `Your invite for ${pn} is ready`, text, forward_text: forward, link, channel: 'email' },
  },
};
