// W4 · node "Invite prompt"  (Code node, Mode: Run Once for Each Item) — on place_created.
// Input $json: { event, place } from W0. Output: the place + a Gemini request for one curated invite message.
// Cohort A = curiosity-gap invite; cohort B = offer-led invite (both are honest; B names the 48-hour gift).
const r = $json.place || $json;
const first = n => String(n || '').trim().split(/\s+/)[0];
const QUESTIONS = ['Sing in the shower, or dance in the kitchen?', 'Surprises for you?', 'Our perfect lazy Sunday starts with…',
  'What would you cook for me first?', 'The first thing we do when we see each other again?', 'Pick a little ritual for us', 'Which room would you decorate first?'];
const q = $json.event?.props?.letter_question || QUESTIONS[Math.floor(Date.now() / 864e5) % QUESTIONS.length];
const prompt = `Write ONE short WhatsApp message that ${first(r.builder_name)} will send to ${first(r.partner_name)}, their partner who lives far away, inviting them into a little shared pixel room called Soultied.
Write in ${first(r.builder_name)}'s own voice: first person, warm, a little playful, never salesy. Under 180 characters (a link is added after, and the whole thing must fit a short WhatsApp message). No emojis in a row, no hashtags, no exclamation marks in a row, no "unlock", no urgency words.
Make it feel personal and specific rather than generic: pick the one or two details below that make it most theirs.
Facts you may use: ${first(r.builder_name)} is already on the couch by the fire; there is a cat called Biscuit who needs a name; ${first(r.builder_name)} answered today's question: "${q}"; ${first(r.partner_name)} answers theirs to see it.${r.cohort === 'B' ? ' If they join within 2 days of the invite, they both get 2 weeks of Plus for free. Say this once, plainly, and always keep the condition (join within 2 days); never promise Plus without it.' : ''}${r.builder_line ? `
A line ${first(r.builder_name)} typed for them: "${r.builder_line}" (work it in naturally).` : ''}
Do not include a link; it is added after.
Return ONLY JSON: {"message": string}`;
return {
  json: {
    place: r,
    question: q,
    gemini_body: { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.9 } },
  },
};
