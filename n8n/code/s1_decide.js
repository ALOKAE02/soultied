// S1 · node "Decide"  (Code node, Mode: Run Once for Each Item) — runs after the "Gemini critic" HTTP Request.
// Input $json: the Gemini generateContent response. Reads the draft from the node named in HARD_RULES_NODE.
// Rule: strict JSON or it is a fail. A parse failure is never a pass.
const HARD_RULES_NODE = 'Hard rules'; // in the second pass after a redraft, change this to 'Hard rules 2'
const draft = $(HARD_RULES_NODE).item.json;
const msg = draft.message || draft;
let ai = null, parse_error = '';
try {
  const txt = $json.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const j = JSON.parse(txt.replace(/^```json\s*|```$/g, '').trim());
  if (typeof j.pass !== 'boolean' || !Array.isArray(j.reasons) || !['cosy', 'neutral', 'pushy', 'guilty'].includes(j.tone)) throw new Error('bad shape');
  ai = j;
} catch (e) { parse_error = String(e.message || e); }

const aiPass = !!ai && ai.pass && ['cosy', 'neutral'].includes(ai.tone);
const pass = draft.hard_pass && aiPass;
const reasons = [...draft.hard_reasons, ...(ai ? ai.reasons : [`critic output unreadable: ${parse_error}`])];
const { gemini_body, hard_pass, hard_reasons, ...rest } = draft;
const limit = ({ whatsapp: 300, reply: 900, email: 1500, post: 2200 })[msg.channel] || 1500;
return {
  json: {
    ...rest,
    brand_check: pass ? 'pass' : 'fail',
    tone: ai?.tone || 'unknown',
    reasons,
    // ready for the one redraft attempt (forward_text, if any, is rewritten too and must stay under 300 characters)
    redraft_body: pass ? null : {
      contents: [{ role: 'user', parts: [{ text: `Rewrite this Soultied message so it is warm, calm and specific, with no hype, no urgency and no guilt. Keep every fact, name, date, price, code and link exactly. Copy any sentence that mentions Plus, a price, a code or a deadline word for word, including its condition. "text" stays under ${limit} characters, "forward_text" under 300.\nProblems to fix: ${reasons.join('; ')}.\nReturn ONLY JSON {"text": string, "forward_text": string}.\n\ntext: """${msg.text || ''}"""\nforward_text: """${msg.forward_text || ''}"""` }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.6 },
    },
  },
};
