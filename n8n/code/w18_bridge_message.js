// W18 · node "Bridge message"  (Code node, Mode: Run Once for All Items) — after "Past bridge sends" (outbox rows for this pair).
// Applies the pacing rules (once per pair a week; the gift once per pair, ever), then builds one Deliver item.
// The copy names no one and says nothing about what they watched: two people watching together is not proof they're a couple.
// ---- settings (n8n Cloud blocks $env). Edit the values here, or create n8n Variables with the same
// names (Overview → Variables, if your plan has it) and they win over these. Keep this block identical in every node.
const ENV = { DRY_RUN: 'true', DRY_RUN_EMAIL: 'true', TEST_INBOX: 'you@example.com', CLOCK_SPEED: '720', QUIET_HOURS_OFF: 'true',
  SITE_URL: 'https://alokae02.github.io/soultied', RESEND_FROM: 'Soultied <onboarding@resend.dev>', TELEGRAM_APPROVERS: '' };
for (const k of Object.keys(ENV)) { try { const v = $vars[k]; if (v !== undefined && v !== null && v !== '') ENV[k] = String(v); } catch { /* no Variables */ } }
// ----
const c = $('Bridge check').first().json;
const DAY = 864e5 / Number(ENV.CLOCK_SPEED || 1);
const rows = $input.all().map(i => i.json).filter(r => r.msg_id);
const bridgeSends = rows.filter(r => r.workflow === 'W18' && /^sent/.test(String(r.status)) && r.sent_at);
if (bridgeSends.some(r => Date.now() - Date.parse(r.sent_at) < 7 * DAY)) return []; // already prompted this week
if (!c.reachable.length) return []; // nobody we may email: the in-extension card is the only touch
const giftOpen = bridgeSends.length === 0; // the 48-hour gift is offered to a pair once, ever
const [a, b] = c.reachable;
const link = `${ENV.SITE_URL}/?src=extension_bridge&ref=${encodeURIComponent(c.pair_key)}`;
const text = `That was a good movie night. Want a place to keep doing this together?

A little room of your own: a letter to open each day, games for two, and every movie night on the same couch.${giftOpen ? `

Build it together: if you're both in within 2 days, you get 2 weeks of Plus.` : ''}`;
const place = {
  place_id: c.pair_key, status: b ? 'seated' : 'created', source: 'extension_bridge', offer_flags: '{}', nudges_sent: 0,
  builder_name: a.name || '', builder_email: a.email, builder_tz: a.timezone || 'Asia/Kolkata', consent_email: true,
  ...(b ? { partner_name: b.name || '', partner_email: b.email, partner_tz: b.timezone || 'Asia/Kolkata', partner_consent_email: true } : {}),
};
return [{
  json: {
    place, audience: b ? 'both' : 'builder', type: 'bridge',
    history: rows.map(r => ({ audience: r.audience, status: r.status, sent_at: r.sent_at })),
    message: { place_id: c.pair_key, workflow: 'W18', step: 'bridge_' + (c.party_id || 'x').slice(0, 20), subject: 'Keep this room for the two of you?', text, link, channel: 'email' },
  },
}];
