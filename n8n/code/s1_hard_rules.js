// S1 · node "Hard rules"  (Code node, Mode: Run Once for Each Item)
// Input $json: { place, audience, type, message: { text, forward_text?, channel, first_stitches? } }
//          or a bare { text, channel } (W1 public replies).
// Output: the input plus { hard_pass, hard_reasons[] } and a ready Gemini critic request body.
const BANNED = ['unlock', 'revolutionis', 'revolutioniz', 'premium engagement', 'limited time', 'hurry', 'act now',
  'last chance', "don't miss", 'only today', 'netflix logo', 'prime logo', 'sexy', 'nsfw',
  // every message must carry something: no empty check-ins, no guilt, no fake urgency
  'just checking in', 'checking in on you', 'just wanted to check', 'we miss you', 'we missed you', "haven't seen you",
  'where have you been', 'where did you go', "don't forget", 'ending soon', 'expires soon', 'expiring soon',
  'only a few left', 'last day to', 'before it’s gone', "before it's gone", 'you promised', 'you said you would'];
const LIMITS = { whatsapp: 300, reply: 900, email: 1500, post: 2200 };
const msg = $json.message || $json;
const channel = msg.channel || 'email';
const text = String(msg.text || '');
const fwd = String(msg.forward_text || '');
const all = [text, fwd].filter(Boolean).join('\n\n');
const lower = all.toLowerCase();
const reasons = [];
for (const w of BANNED) if (lower.includes(w)) reasons.push(`uses "${w}"`);
if (text.length > (LIMITS[channel] || 1500)) reasons.push(`too long for ${channel}: ${text.length}/${LIMITS[channel] || 1500}`);
if (fwd.length > LIMITS.whatsapp) reasons.push(`forward text too long for WhatsApp: ${fwd.length}/300`);
if (msg.first_stitches && /stitches/i.test(all) && !/(currency|decorat)/i.test(all)) reasons.push('first mention of Stitches must say what they are');
if (/after dark/i.test(all) && !/(opt|grown-up|just for you two)/i.test(all)) reasons.push('"After dark" needs a gentle explanation');
if (/(aanya|rohan)\s+(said|says|loved|told us)/i.test(all) && channel === 'post') reasons.push('Aanya and Rohan are demo characters; no testimonial claims');
// an offer of free Plus must always carry its condition, or it becomes a promise we'd have to keep for everyone
for (const part of all.split(/\n{2,}|(?<=[.?!])\s+(?=\d+\.\s)/)) {
  if (/(2|two)\s+weeks?\s+of\s+plus/i.test(part) && !/(within|in)\s+(2|two|48)\s*(days?|hours?)|by\s+\w+day|48[- ]hour|both\s+opened|both\s+open|plus is on/i.test(part)) {
    reasons.push('offers 2 weeks of Plus without the join-within-2-days condition'); break;
  }
}
if (/!{2,}|\b[A-Z]{5,}\b/.test(all.replace(/\b[A-Z]{2}-[A-Z0-9]{6}\b/g, ''))) reasons.push('shouting (!! or ALL CAPS)');

const prompt = `You check copy for Soultied, a cosy pixel-art room for long-distance couples.
Voice: warm, calm, specific, a little playful. Never pushy, never guilt-tripping, no fake urgency, no hype words.
Return ONLY JSON: {"pass": boolean, "reasons": string[], "tone": "cosy"|"neutral"|"pushy"|"guilty"}.
Fail if the tone is pushy or guilty, if it pressures the reader, or if it promises something not stated.
A real offer with its real condition is honest, not urgency: "if you join within 2 days", "until Thursday 9 PM", "for your first year" are fine.
Fake urgency means countdowns, "hurry", "last chance", "only a few left" or invented scarcity.
Copy (channel: ${channel}):
"""${all}"""`;

return {
  json: {
    ...$json,
    hard_pass: reasons.length === 0,
    hard_reasons: reasons,
    gemini_body: {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
    },
  },
};
