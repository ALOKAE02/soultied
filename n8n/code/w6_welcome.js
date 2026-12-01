// W6 · node "Welcome"  (Code node, Mode: Run Once for Each Item)
// Input $json: { event, place } from W0 (place = the row just written after partner_joined).
// Output: the welcome message for both, the Stitches gift call, and flag updates.
// ---- settings (n8n Cloud blocks $env). Edit the values here, or create n8n Variables with the same
// names (Overview → Variables, if your plan has it) and they win over these. Keep this block identical in every node.
const ENV = { DRY_RUN: 'true', DRY_RUN_EMAIL: 'true', TEST_INBOX: 'you@example.com', CLOCK_SPEED: '720', QUIET_HOURS_OFF: 'true',
  SITE_URL: 'https://alokae02.github.io/soultied', RESEND_FROM: 'Soultied <onboarding@resend.dev>', TELEGRAM_APPROVERS: '' };
for (const k of Object.keys(ENV)) { try { const v = $vars[k]; if (v !== undefined && v !== null && v !== '') ENV[k] = String(v); } catch { /* no Variables */ } }
// ----
const r = $json.place || $json;
const flags = (() => { try { return JSON.parse(r.offer_flags || '{}'); } catch { return {}; } })();
const first = n => String(n || '').trim().split(/\s+/)[0];
const bn = first(r.builder_name), pn = first(r.partner_name);
const withinGift = r.hours_to_seat !== '' && Number(r.hours_to_seat) <= 48;

if (flags.welcome_sent) return { json: { skip: true, reason: 'welcome already sent' } }; // one gift per place, ever

const text = `You're both home. ${bn}'s on the couch, ${pn} just walked in, and Biscuit wants to be fed by both of you.

Your housewarming gift: 150 Stitches, Soultied's little currency for decorating your room together. Pick your first lamp tonight?${withinGift ? `

And because you moved in within 48 hours: 2 weeks of Plus are yours. They switch on as soon as you've both opened a letter.` : ''}`;

flags.welcome_sent = true;
flags.welcome_due = false;
flags.stitches_explained = true;
flags.stitches_gift = 150;
if (withinGift) flags.trial_pending = true;

return {
  json: {
    place: r,
    audience: 'both',
    type: 'welcome',
    message: { place_id: r.place_id, workflow: 'W6', step: 'welcome', subject: "You're both home", text, link: (ENV.SITE_URL || 'https://alokae02.github.io/soultied') + '/', channel: 'email', first_stitches: true },
    // the gift itself: Soultied's API in production, a logged mock webhook in the demo
    gift_call: { place_id: r.place_id, grant: 'stitches', amount: 150, reason: 'housewarming' },
    update: { place_id: r.place_id, offer_flags: JSON.stringify(flags), status: r.status === 'seated' ? 'first_week' : r.status },
  },
};
