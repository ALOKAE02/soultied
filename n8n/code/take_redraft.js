// Deliver · node "Take redraft"  (Code node, Mode: Run Once for Each Item) — after the "Gemini redraft" HTTP Request.
// Puts the rewritten text back into the message and flags it, so the second brand check runs on it.
const prev = $('Decide').item.json;
let j = {};
try { j = JSON.parse(($json.candidates?.[0]?.content?.parts?.[0]?.text || '').trim()); } catch { /* keep the old text: it will fail again and go to a person */ }
const msg = prev.message || {};
const { redraft_body, brand_check, tone, reasons, ...rest } = prev;
return {
  json: {
    ...rest,
    first_reasons: reasons,
    message: { ...msg, text: j.text || msg.text, forward_text: msg.forward_text ? (j.forward_text || msg.forward_text) : msg.forward_text, redrafted: true },
  },
};
