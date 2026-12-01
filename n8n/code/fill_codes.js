// node "Fill codes"  (Code node, Mode: Run Once for All Items) — after the S4 vault call(s) in W6b / W9.
// Input: one item per reserved code ({ code, type }). Reads the message from the node named in SOURCE_NODE.
// Replaces {{BONUS_NIGHT}}, {{HOUSEWARMING}}, {{PLUS_TRIAL}} with the real codes.
const SOURCE_NODE = 'Limit offer'; // in W6b change this to 'Trial check'
const base = $(SOURCE_NODE).first().json;
let text = base.message.text;
const codes = [];
for (const { json: c } of $input.all()) {
  if (!c.code) continue;
  codes.push(c.code);
  text = text.replace(`{{${String(c.type).toUpperCase()}}}`, c.code);
}
if (/\{\{[A-Z_]+\}\}/.test(text)) throw new Error('A code placeholder was not filled. Is the vault out of free codes of that type?');
return [{ json: { ...base, codes, message: { ...base.message, text } } }];
