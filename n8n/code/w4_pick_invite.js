// W4 · node "Pick invite"  (Code node, Mode: Run Once for Each Item) — after the Gemini HTTP Request.
// Parses the 3 options (falls back to a template if Gemini fails), builds the email + forward card for Deliver.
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
let options = [];
try {
  const j = JSON.parse(($json.candidates?.[0]?.content?.parts?.[0]?.text || '').trim());
  options = (j.options || []).filter(s => typeof s === 'string' && s.length > 20 && s.length <= 260).slice(0, 3);
} catch { /* fall through to the template */ }
if (options.length < 3) {
  options = [
    `${pn}, I made us a little place. I'm on the couch, the fire's lit, and our cat Biscuit still needs a name. I answered today's question: answer yours to see mine.`,
    `Saved you a seat on our couch. There's a cat, a fireplace and a question waiting for you: "${base.question}"`,
    `I found a tiny room for the two of us. Come sit with me for a minute?`,
  ].slice(0, 3);
}
const withLink = s => `${s} ${link}`;
const text = `Here are three ways to invite ${pn}. Pick the one that sounds most like you and send it yourself, from your own WhatsApp or messages. We never message ${pn} ourselves.

1. ${options[0]}

2. ${options[1]}

3. ${options[2]}`;
return {
  json: {
    place: r,
    audience: 'builder',
    type: 'invite',
    message: { place_id: r.place_id, workflow: 'W4', step: 'invite_options', subject: `Three ways to invite ${pn}`, text, forward_text: withLink(options[0]).slice(0, 300), link, channel: 'email' },
  },
};
