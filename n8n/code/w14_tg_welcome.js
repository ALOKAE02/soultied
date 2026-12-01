// W14 · node "Welcome note prompt"  (Code node, Mode: Run Once for Each Item) — after "Find place".
// Input $json: the `places` row for the person who pressed Start. Reads who they are from "Parse button".
// Output: the place, who to write to, a Gemini request for a short curated note, and a written fallback.
// who to write to: from the Start link ("Parse button") or from a phone match ("Match phone" adds _who)
const r = $json || {};
const s = r._who || $('Parse button').item.json;
const first = n => String(n || '').trim().split(/\s+/)[0];
const role = s.role, other = role === 'builder' ? 'partner' : 'builder';
const me = first(r[role + '_name']) || s.tg_first_name || 'there';
const them = first(r[other + '_name'] || r.partner_name) || 'your person';
const tz = r[role + '_tz'] || 'Asia/Kolkata';
const QUESTIONS = ['Sing in the shower, or dance in the kitchen?', 'Surprises for you?', 'Our perfect lazy Sunday starts with…',
  'What would you cook for me first?', 'The first thing we do when we see each other again?', 'Pick a little ritual for us', 'Which room would you decorate first?'];
const q = QUESTIONS[Math.floor(Date.now() / 864e5) % QUESTIONS.length];
const seated = !!r.partner_joined_at;
const giftOpen = !seated && r.gift_deadline && Date.parse(r.gift_deadline) > Date.now();
const deadline = giftOpen ? new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', hour: 'numeric', minute: '2-digit' }).format(new Date(r.gift_deadline)) : '';
const found = !!r.place_id;
// the builder's note ends with a nudge to invite their partner, with the partner's own join link
const SITE = (() => { try { const v = $vars.SITE_URL; if (v) return String(v); } catch { /* no Variables */ } return 'https://alokae02.github.io/soultied'; })();
const inviteLink = role === 'builder' && !seated && found
  ? `${SITE}/?join=${encodeURIComponent(r.place_id)}&from=${encodeURIComponent(me)}&pn=${encodeURIComponent(them)}&src=telegram` : '';
const wantsIt = String(r[role + '_telegram_ok'] ?? 'true').toLowerCase() !== 'false';

const facts = [
  `You are writing to ${me}.`,
  seated ? `${me} and ${them} are both in their little room now.` : (role === 'builder' ? `${me} built the room and saved a seat for ${them}, who has not joined yet.` : `${me} just joined ${them}'s room.`),
  `Today's question in their daily letter: "${q}".`,
  r.builder_line && role === 'builder' ? `A line ${me} wrote for ${them}: "${r.builder_line}".` : '',
  giftOpen ? `If ${them} joins by ${deadline} (${me}'s time), they both get 2 weeks of Plus. Mention this once, with the deadline.` : '',
  seated ? 'They have 150 Stitches, Soultied\'s little currency for decorating the room together.' : '',
  'There is a cat called Biscuit on the rug who still needs a name.',
].filter(Boolean).join(' ');

const prompt = `Write a short Telegram welcome note from Soultied, a cosy pixel-art room for long-distance couples.
Voice: warm, calm, specific, a little playful. No hype, no urgency words, no "unlock", no exclamation marks in a row, at most one emoji.
Use only these facts: ${facts}
${inviteLink ? `End by warmly nudging ${me} to send ${them} their invite now (the link is added after your note, so do not write a link).` : 'End with one small, concrete thing to do tonight.'} Under 420 characters. Plain text, no markdown.
Return ONLY JSON {"note": string}.`;

const fallback = seated
  ? `Hi ${me}, you're both home. Biscuit is on the rug, the fire is going, and today's letter asks: "${q}" Open it tonight and you'll see ${them}'s answer once you've both replied.`
  : role === 'builder'
    ? `Hi ${me}, your little room is ready and ${them}'s seat is saved by the fire.${giftOpen ? ` If ${them} joins by ${deadline} your time, you both get 2 weeks of Plus.` : ''} Today's letter asks: "${q}" Answer it tonight so it's waiting for ${them}.`
    : `Hi ${me}, welcome in. ${them} saved you the seat by the fire. Today's letter asks: "${q}" Answer it and you'll see what ${them} picked.`;

return {
  json: {
    found, wants_it: wantsIt, place_id: s.place_id, role, chat_id: s.chat_id, fallback, invite_link: inviteLink, partner_first: them,
    gemini_body: { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.8 } },
  },
};
