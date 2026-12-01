// W5 · node "Due nudges"  (Code node, Mode: Run Once for All Items)
// Input: every row of `places` (from a Google Sheets "Get Row(s)" with no filter).
// Output: one item per place whose next seat nudge is due, with the message and the new clock fields.
// Settings: CLOCK_SPEED (same as W0), SITE_URL.
// ---- settings (n8n Cloud blocks $env). Edit the values here, or create n8n Variables with the same
// names (Overview → Variables, if your plan has it) and they win over these. Keep this block identical in every node.
const ENV = { DRY_RUN: 'true', DRY_RUN_EMAIL: 'true', TEST_INBOX: 'you@example.com', CLOCK_SPEED: '720', QUIET_HOURS_OFF: 'true',
  SITE_URL: 'https://alokae02.github.io/soultied', RESEND_FROM: 'Soultied <onboarding@resend.dev>', TELEGRAM_APPROVERS: '' };
for (const k of Object.keys(ENV)) { try { const v = $vars[k]; if (v !== undefined && v !== null && v !== '') ENV[k] = String(v); } catch { /* no Variables */ } }
// ----
const SPEED = Number(ENV.CLOCK_SPEED || 1);
const H = 3600e3 / SPEED;
const now = Date.now();
const SITE = ENV.SITE_URL || 'https://alokae02.github.io/soultied';

// normal: 6 h, 24 h, 48 h, then the 72 h rescue. High risk (S3 >= 0.6): the rescue moves up to 24 h.
const PLAN = {
  normal: [['nudge_1', 6], ['nudge_2', 24], ['nudge_3', 48], ['rescue', 72]],
  high: [['nudge_1', 6], ['rescue', 24], ['nudge_3', 48]],
};
const first = n => String(n || '').trim().split(/\s+/)[0] || 'your person';
const fmt = (iso, tz) => new Intl.DateTimeFormat('en-US', { timeZone: tz || 'Asia/Kolkata', weekday: 'long', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const QUESTIONS = ['sing in the shower, or dance in the kitchen?', 'surprises: love them, or like a hint?', 'what would you cook for me first?'];

const out = [];
for (const item of $input.all()) {
  const r = item.json;
  if (!r.place_id || r.status !== 'invite_shared' || r.partner_joined_at) continue; // re-read state: joined = stop
  if (!r.next_action || !r.next_action_at || Date.parse(r.next_action_at) > now) continue;

  const high = Number(r.risk_score || 0) >= 0.6;
  const plan = PLAN[high ? 'high' : 'normal'];
  const idx = plan.findIndex(([s]) => s === r.next_action);
  if (idx < 0) continue;
  const step = r.next_action;
  const nextStep = plan[idx + 1];
  const pn = first(r.partner_name), bn = first(r.builder_name);
  const tz = r.builder_tz;
  const giftOpen = r.gift_deadline && Date.parse(r.gift_deadline) > now;
  const deadline = giftOpen ? fmt(r.gift_deadline, tz) : '';
  const link = `${SITE}/?join=${encodeURIComponent(r.place_id)}&from=${encodeURIComponent(bn)}&pn=${encodeURIComponent(pn)}&src=invite`;
  const q = QUESTIONS[(Number(r.nudges_sent) || 0) % QUESTIONS.length];

  let subject, text, forward;
  if (step === 'nudge_1') {
    subject = `${pn} hasn't found the couch yet`;
    text = high && giftOpen
      ? `Your 2 weeks of Plus are still waiting for you both: if ${pn} joins by ${deadline} your time, they're yours.\n\nHere's a little something to send them tonight.`
      : `${pn} hasn't found the couch yet. Here's tonight's question to send them: ${q}`;
    forward = `${pn}, quick one before bed: ${q} Answer here and you'll see mine: ${link}`;
  } else if (step === 'nudge_2') {
    subject = 'Biscuit is still waiting for a name';
    text = `Biscuit is waiting to be named.${giftOpen ? ` The 48-hour Plus gift is still open until ${deadline} your time.` : ''}\n\nHere's a doodle-card to forward to ${pn}.`;
    forward = `I need your help naming our cat. I'm thinking Biscuit, but you get a vote: ${link}`;
  } else if (step === 'nudge_3') {
    subject = 'No rush';
    text = `No rush. Your room's there when ${pn} is ready. The fire stays on low.`;
    forward = `Whenever you're ready, your seat's saved: ${link}`;
  } else { // rescue
    subject = `Try a movie night with ${pn}, no account needed`;
    text = `Sometimes the easiest door is a film. Send ${pn} a watch-together link: no sign-up, it opens on any phone. If they like it, the couch is right there.`;
    forward = `Movie tonight? Press play with me here, no sign-up: ${link}&mode=watch`;
  }

  out.push({
    json: {
      place: r,
      type: step === 'rescue' ? 'seat_rescue' : 'seat_nudge',
      audience: 'builder',
      message: { place_id: r.place_id, workflow: 'W5', step, subject, text, forward_text: forward, link, channel: 'email' },
      update: {
        place_id: r.place_id,
        nudges_sent: (Number(r.nudges_sent) || 0) + 1,
        next_action: nextStep ? nextStep[0] : 'done',
        next_action_at: nextStep ? new Date(Date.parse(r.invite_shared_at) + nextStep[1] * H).toISOString() : '',
        status: nextStep ? r.status : (r.partner_joined_at ? r.status : 'empty'),
      },
    },
  });
}
return out;
