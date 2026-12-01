// W4 · node "Invite prompt"  (Code node, Mode: Run Once for Each Item) — on place_created.
// Input $json: { event, place } from W0. Output: the place + a Gemini request for one curated invite message.
// The note should feel like a love letter, not an ad. Cohort A = feeling + curiosity only; cohort B adds the 48-hour gift
// at the very end (both honest; the gift always keeps its condition).
const r = $json.place || $json;
const first = n => String(n || '').trim().split(/\s+/)[0];
const QUESTIONS = ['Sing in the shower, or dance in the kitchen?', 'Surprises for you?', 'Our perfect lazy Sunday starts with…',
  'What would you cook for me first?', 'The first thing we do when we see each other again?', 'Pick a little ritual for us', 'Which room would you decorate first?'];
const q = $json.event?.props?.letter_question || QUESTIONS[Math.floor(Date.now() / 864e5) % QUESTIONS.length];
const B = first(r.builder_name), Pn = first(r.partner_name);
const gift = r.cohort === 'B';
const prompt = `You are helping ${B} write ONE WhatsApp message to ${Pn}, the person they love, who lives far away. It invites ${Pn} into a little shared room ${B} just made for the two of them on Soultied.
It must read like ${B} wrote it with their heart in it, not like an ad. The goal is that ${Pn} smiles, feels missed and wanted, and wants to tap the link right now.

How to write it:
- Open with the feeling: the distance, missing them, or something small only they share. Never open with the app's name.
- Make ${Pn} feel chosen: ${B} saved them the seat next to them by the fire; it is not the same without them.
- Use the ONE most personal detail you have${r.builder_line ? `, ideally this line ${B} wrote for them: "${r.builder_line}"` : ''}. Specific beats sweet.
- Add a little curiosity: ${B} already answered today's question ("${q}") and ${Pn} only sees the answer after answering theirs.
- End with one soft, easy ask, like "come sit with me tonight?"${gift ? `
- Then, at the very end and in a few words, the gift with its condition kept exactly: if ${Pn} joins within 2 days, they both get 2 weeks of Plus.` : ''}
- Mention Soultied at most once, in passing. No feature lists.

Never invent anything: no weather, events, memories, places or plans that are not in the details above. If there is no personal line, lean on the feeling of missing them and the saved seat.
Rules: first person as ${B}; warm, tender, a little playful; never pushy, guilt-tripping or needy ("why haven't you", "you never"); no hype, no "unlock", no urgency words, no exclamation marks in a row, at most one emoji, no hashtags.
Between 120 and 190 characters (a link is added after, and it must fit one short WhatsApp message). Do not include a link.

Two examples of the feeling (do not copy them, use ${B}'s own details):
"Every evening I wish you were on this couch. So I made us one: a little room with a fire and your seat saved next to mine. I answered today's question. Come see mine?"
"Five time zones and I still save you the warm side of the couch. Made us a tiny room tonight; I left you a question. Answer yours and you'll see what I said."

Return ONLY JSON: {"message": string}`;
return {
  json: {
    place: r,
    question: q,
    gemini_body: { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.9 } },
  },
};
