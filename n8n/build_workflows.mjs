// Generates every n8n workflow as JSON in n8n/workflows/, from the tested Code-node files in n8n/code/.
//   node n8n/build_workflows.mjs
// Placeholders filled in at load time: __IFOPTS__ (the instance's If-node options), __ID_<WF>__ (sub-workflow ids),
// __CRED_<NAME>__ (credential ids), __CHAT_ID__ (Telegram chat id).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = dirname(fileURLToPath(import.meta.url));
const code = f => readFileSync(join(dir, 'code', f), 'utf8');
const header = f => readFileSync(join(dir, 'sheets', f), 'utf8').split(/\r?\n/)[0].split(',');
const SHEET_ID = '1oK2cACHa0EgzvsgFW7c1DMq-DAnKm5d5mbKeQhI5OMU';
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent';
const CRED = {
  sheets: { googleSheetsOAuth2Api: { id: 'BXlWQEgIDEfUotRo', name: 'Sheets' } },
  secret: { httpHeaderAuth: { id: 'UZvMih11a4R8FFgc', name: 'Soultied secret' } },
  gemini: { httpHeaderAuth: { id: '__CRED_GEMINI__', name: 'Gemini key' } },
  resend: { httpHeaderAuth: { id: '__CRED_RESEND__', name: 'Resend key' } },
  telegram: { telegramApi: { id: '__CRED_TELEGRAM__', name: 'Soultied bot' } },
};
const TRIGGER = 'When Executed by Another Workflow';

let uid = 0;
const id = () => `n${(++uid).toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

// ---------- node helpers ----------
const node = (name, type, typeVersion, parameters, pos, extra = {}) => ({ id: id(), name, type, typeVersion, position: pos, parameters, ...extra });
const codeNode = (name, src, pos, mode = 'each') => node(name, 'n8n-nodes-base.code', 2,
  mode === 'each' ? { mode: 'runOnceForEachItem', jsCode: src } : { jsCode: src }, pos);
const inline = (name, js, pos, mode = 'each') => codeNode(name, js, pos, mode);
const doc = { __rl: true, mode: 'id', value: SHEET_ID };
const sheet = name => ({ __rl: true, mode: 'name', value: name });
const schemaOf = cols => cols.map(c => ({ id: c, displayName: c, required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true }));
const HEAD = { places: header('places.csv'), events_log: header('events_log.csv'), outbox: header('outbox.csv'), vault: header('vault.csv').slice(0, 8), find_inbox: header('find_inbox.csv') };
const gsRead = (name, tab, filters, pos, always = true) => node(name, 'n8n-nodes-base.googleSheets', 4.7, {
  operation: 'read', documentId: doc, sheetName: sheet(tab),
  ...(filters.length ? { filtersUI: { values: filters.map(([c, v]) => ({ lookupColumn: c, lookupValue: v })) } } : {}),
  ...(filters.length > 1 ? { combineFilters: 'AND' } : {}), options: {},
}, pos, { credentials: CRED.sheets, ...(always ? { alwaysOutputData: true } : {}) });
const gsAppendManual = (name, tab, map, pos) => node(name, 'n8n-nodes-base.googleSheets', 4.7, {
  operation: 'append', documentId: doc, sheetName: sheet(tab),
  columns: { mappingMode: 'defineBelow', value: map, matchingColumns: [], schema: schemaOf(HEAD[tab]), attemptToConvertTypes: false, convertFieldsToString: false },
  options: {},
}, pos, { credentials: CRED.sheets });
const gsAppendAuto = (name, tab, pos) => node(name, 'n8n-nodes-base.googleSheets', 4.7, {
  operation: 'append', documentId: doc, sheetName: sheet(tab),
  columns: { mappingMode: 'autoMapInputData', value: {}, matchingColumns: [], schema: schemaOf(HEAD[tab]), attemptToConvertTypes: false, convertFieldsToString: false },
  options: {},
}, pos, { credentials: CRED.sheets });
const gsUpsert = (name, tab, match, pos, op = 'appendOrUpdate') => node(name, 'n8n-nodes-base.googleSheets', 4.7, {
  operation: op, documentId: doc, sheetName: sheet(tab),
  columns: { mappingMode: 'autoMapInputData', value: {}, matchingColumns: [match], schema: schemaOf(HEAD[tab]), attemptToConvertTypes: false, convertFieldsToString: false },
  options: {},
}, pos, { credentials: CRED.sheets });
const gsDeleteRow = (name, tab, pos) => node(name, 'n8n-nodes-base.googleSheets', 4.7, {
  operation: 'delete', documentId: doc, sheetName: sheet(tab), toDelete: 'rows', startIndex: '={{ $json.row_number }}', numberToDelete: 1,
}, pos, { credentials: CRED.sheets });
const ifNode = (name, left, op, pos, right = '') => node(name, 'n8n-nodes-base.if', 2.2, {
  conditions: { options: '__IFOPTS__', conditions: [{ id: id(), leftValue: left, rightValue: right, operator: op }], combinator: 'and' },
  looseTypeValidation: true, options: {},
}, pos);
const OP = {
  isTrue: { type: 'boolean', operation: 'true', singleValue: true },
  isFalse: { type: 'boolean', operation: 'false', singleValue: true },
  empty: { type: 'string', operation: 'empty', singleValue: true },
  equals: { type: 'string', operation: 'equals' },
};
const switchIdx = (name, list, expr, pos) => node(name, 'n8n-nodes-base.switch', 3.2, {
  // the extra last output catches anything not in the list (it leads nowhere), so an unknown value never errors
  mode: 'expression', numberOutputs: list.length + 1,
  output: `={{ (i => i < 0 ? ${list.length} : i)(${JSON.stringify(list)}.indexOf(${expr})) }}`, options: {},
}, pos);
const respond = (name, body, codeNum, pos) => node(name, 'n8n-nodes-base.respondToWebhook', 1.5, { respondWith: 'json', responseBody: body, options: { responseCode: codeNum } }, pos);
const trigger = pos => node(TRIGGER, 'n8n-nodes-base.executeWorkflowTrigger', 1.1, { inputSource: 'passthrough' }, pos);
const exec = (name, wf, pos, wait = true) => node(name, 'n8n-nodes-base.executeWorkflow', 1.1, {
  source: 'database', workflowId: { __rl: true, mode: 'id', value: `__ID_${wf}__` }, mode: 'each', options: { waitForSubWorkflow: wait },
}, pos);
const gemini = (name, bodyExpr, pos) => node(name, 'n8n-nodes-base.httpRequest', 4.2, {
  method: 'POST', url: GEMINI, authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
  sendBody: true, specifyBody: 'json', jsonBody: `={{ JSON.stringify(${bodyExpr}) }}`, options: { timeout: 25000 },
}, pos, { credentials: CRED.gemini, onError: 'continueRegularOutput', retryOnFail: true, maxTries: 3, waitBetweenTries: 4000 });
const telegram = (name, text, pos, buttons) => node(name, 'n8n-nodes-base.telegram', 1.2, {
  // HTML mode with escaping: Markdown mode breaks on a single underscore (place ids, emails)
  chatId: '__CHAT_ID__', text: '={{ String(' + text.replace(/^=\{\{\s*/, '').replace(/\s*\}\}\s*$/, '') + ").replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') }}",
  ...(buttons ? { replyMarkup: 'inlineKeyboard', inlineKeyboard: { rows: [{ row: { buttons: buttons.map(([t, cb]) => ({ text: t, additionalFields: { callback_data: cb } })) } }] } } : {}),
  additionalFields: { appendAttribution: false, parse_mode: 'HTML' },
}, pos, { credentials: CRED.telegram });
// a photo with the message as its caption (Telegram caps captions at 1024 characters)
const telegramPhoto = (name, chatId, imageExpr, captionExpr, pos) => node(name, 'n8n-nodes-base.telegram', 1.2, {
  operation: 'sendPhoto', chatId, binaryData: false, file: `={{ ${imageExpr} }}`,
  additionalFields: { caption: `={{ (t => t.length > 1000 ? t.slice(0, 997) + '…' : t)(String(${captionExpr})).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') }}`, parse_mode: 'HTML' },
}, pos, { credentials: CRED.telegram });
const schedule = (name, rule, pos) => node(name, 'n8n-nodes-base.scheduleTrigger', 1.2, { rule: { interval: [rule] } }, pos);
const manual = pos => node('Run by hand', 'n8n-nodes-base.manualTrigger', 1, {}, pos);

// connections: [from, to, fromOutput = 0]
function wire(list) {
  const c = {};
  for (const [from, to, out = 0] of list) {
    c[from] = c[from] || { main: [] };
    while (c[from].main.length <= out) c[from].main.push([]);
    c[from].main[out].push({ node: to, type: 'main', index: 0 });
  }
  return c;
}
const P = (x, y) => [x * 240, y * 180];
const wf = (name, nodes, conns, extra = {}) => ({ name, nodes, connections: wire(conns), settings: { executionOrder: 'v1' }, ...extra });

const sub = (src, from, to) => src.replace(from, to);
const OUTBOX_ROW = status => `const j = $json;
return { json: { msg_id: [j.place_id, j.workflow, j.step, j.who].join(':'), place_id: j.place_id, workflow: j.workflow, audience: j.who,
  channel: 'email', draft: String(j.text || '').slice(0, 1000), brand_check: j.brand_check || '', status: '${status}',
  reason: j.reason || '', send_at: j.send_at || '', payload_json: ${status === 'scheduled' ? 'JSON.stringify(j)' : "''"} } };`;
const FLATTEN = `return $input.all().filter(i => i.json.update).map(i => ({ json: i.json.update }));`;
const BUTTONS = idExpr => [['✅ Approve', `=approve:{{ ${idExpr} }}`], ['✖ Reject', `=reject:{{ ${idExpr} }}`], ['✏ Edit', `=edit:{{ ${idExpr} }}`]];
const NOT_SKIPPED = (name, pos) => ifNode(name, '={{ $json.skip === true }}', OP.isFalse, pos);

const W = {};

// ---------- S5 Send ----------
W.S5 = wf('S5 Send', [
  trigger(P(0, 0)),
  gsRead('Find sent', 'outbox', [['msg_id', "={{ [$json.place_id, $json.workflow, $json.step, $json.who].join(':') }}"], ['status', 'sent']], P(1, 0)),
  ifNode('Not sent yet?', '={{ $json.msg_id }}', OP.empty, P(2, 0)),
  inline('Recipient', `return { json: $('${TRIGGER}').item.json };`, P(3, 0)),
  codeNode('Prepare send', code('s5_prepare.js'), P(4, 0)),
  ifNode('Email on?', '={{ $json.send_email }}', OP.isTrue, P(5, 0)),
  node('Resend', 'n8n-nodes-base.httpRequest', 4.2, {
    method: 'POST', url: 'https://api.resend.com/emails', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
    sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.resend_body) }}', options: { timeout: 25000 },
  }, P(6, -1), { credentials: CRED.resend, onError: 'continueRegularOutput', retryOnFail: true, maxTries: 3, waitBetweenTries: 4000 }),
  inline('Outbox row', `return { json: $('Prepare send').item.json.outbox_row };`, P(7, 0)),
  gsAppendAuto('Log sent', 'outbox', P(8, 0)),
  ifNode('Copy to Telegram?', "={{ $('Prepare send').item.json.copy_to_telegram }}", OP.isTrue, P(9, 0)),
  telegramPhoto('Copy to Telegram', '__CHAT_ID__', "$('Prepare send').item.json.image_url", "$('Prepare send').item.json.telegram_text", P(10, 0)),
], [
  [TRIGGER, 'Find sent'], ['Find sent', 'Not sent yet?'], ['Not sent yet?', 'Recipient'], ['Recipient', 'Prepare send'], ['Prepare send', 'Email on?'],
  ['Email on?', 'Resend'], ['Email on?', 'Outbox row', 1], ['Resend', 'Outbox row'], ['Outbox row', 'Log sent'], ['Log sent', 'Copy to Telegram?'],
  ['Copy to Telegram?', 'Copy to Telegram'],
]);

// ---------- S4 Vault ----------
W.S4 = wf('S4 Vault', [
  trigger(P(0, 0)),
  gsRead('Free code', 'vault', [['type', '={{ $json.code_type }}'], ['status', 'free']], P(1, 0), false),
  inline('Pick first', `const t = $('${TRIGGER}').first().json;
const r = $input.first().json;
if (!r || !r.code) throw new Error('The vault has no free ' + t.code_type + ' codes left');
return [{ json: { code: r.code, status: 'reserved', place_id: t.place_id, issued_at: new Date().toISOString() } }];`, P(2, 0), 'all'),
  gsUpsert('Reserve', 'vault', 'code', P(3, 0), 'update'),
  inline('Return code', `return [{ json: { code: $('Pick first').first().json.code, type: $('${TRIGGER}').first().json.code_type } }];`, P(4, 0), 'all'),
], [[TRIGGER, 'Free code'], ['Free code', 'Pick first'], ['Pick first', 'Reserve'], ['Reserve', 'Return code']]);

// ---------- Deliver (S1 → S2 → S5) ----------
W.DELIVER = wf('Deliver', [
  trigger(P(0, 0)),
  // this place's past sends, so S2 can hold each person to 1 message a day and 3 a week across every channel
  gsRead('Recent sends', 'outbox', [['place_id', '={{ $json.place.place_id }}']], P(0, 1)),
  inline('With history', `const base = $('${TRIGGER}').first().json;
const history = $input.all().map(i => i.json).filter(r => r.msg_id).map(r => ({ audience: r.audience, status: r.status, sent_at: r.sent_at }));
return [{ json: { ...base, history } }];`, P(0, 2), 'all'),
  codeNode('Hard rules', code('s1_hard_rules.js'), P(1, 0)),
  gemini('Gemini critic', '$json.gemini_body', P(2, 0)),
  codeNode('Decide', code('s1_decide.js'), P(3, 0)),
  ifNode('Brand ok?', '={{ $json.brand_check }}', OP.equals, P(4, 0), 'pass'),
  codeNode('Consent gate', code('s2_consent_gate.js'), P(5, -1), 'all'),
  switchIdx('Decision', ['send_now', 'send_at', 'skip'], '$json.decision', P(6, -1)),
  exec('Send (S5)', 'S5', P(7, -2)),
  inline('Held row', OUTBOX_ROW('scheduled'), P(7, -1)),
  gsAppendAuto('Log held', 'outbox', P(8, -1)),
  inline('Skip row', OUTBOX_ROW('skipped'), P(7, 0)),
  gsAppendAuto('Log skipped', 'outbox', P(8, 0)),
  gemini('Gemini redraft', '$json.redraft_body', P(5, 1)),
  codeNode('Take redraft', code('take_redraft.js'), P(6, 1)),
  codeNode('Hard rules 2', code('s1_hard_rules.js'), P(7, 1)),
  gemini('Gemini critic 2', '$json.gemini_body', P(8, 1)),
  codeNode('Decide 2', sub(code('s1_decide.js'), "const HARD_RULES_NODE = 'Hard rules';", "const HARD_RULES_NODE = 'Hard rules 2';"), P(9, 1)),
  ifNode('Brand ok 2?', '={{ $json.brand_check }}', OP.equals, P(10, 1), 'pass'),
  inline('Needs person row', `const j = $json; const m = j.message || {};
let npId = [m.place_id, m.workflow, m.step, 'np'].join(':');
if (npId.length > 52) { let x = 2166136261; for (const ch of npId) { x ^= ch.charCodeAt(0); x = Math.imul(x, 16777619) >>> 0; } npId = 'np_' + x.toString(36); } // Telegram button data is capped at 64 bytes
return { json: { msg_id: npId, place_id: m.place_id, workflow: m.workflow, audience: j.audience,
  channel: 'email', draft: String(m.text || '').slice(0, 1000), brand_check: 'fail', status: 'needs_person',
  reason: (j.reasons || []).join('; ').slice(0, 500), payload_json: JSON.stringify({ place: j.place, audience: j.audience, type: j.type, message: m }) } };`, P(11, 2)),
  gsAppendAuto('Log needs person', 'outbox', P(12, 2)),
  telegram('Ask a person', "={{ '🧐 Needs a person · ' + $('Needs person row').item.json.workflow + '\\nWhy: ' + $('Needs person row').item.json.reason + '\\n\\n' + $('Needs person row').item.json.draft }}", P(13, 2), BUTTONS("$('Needs person row').item.json.msg_id")),
], [
  [TRIGGER, 'Recent sends'], ['Recent sends', 'With history'], ['With history', 'Hard rules'], ['Hard rules', 'Gemini critic'], ['Gemini critic', 'Decide'], ['Decide', 'Brand ok?'],
  ['Brand ok?', 'Consent gate'], ['Brand ok?', 'Gemini redraft', 1], ['Consent gate', 'Decision'],
  ['Decision', 'Send (S5)', 0], ['Decision', 'Held row', 1], ['Decision', 'Skip row', 2], ['Held row', 'Log held'], ['Skip row', 'Log skipped'],
  ['Gemini redraft', 'Take redraft'], ['Take redraft', 'Hard rules 2'], ['Hard rules 2', 'Gemini critic 2'], ['Gemini critic 2', 'Decide 2'],
  ['Decide 2', 'Brand ok 2?'], ['Brand ok 2?', 'Consent gate'], ['Brand ok 2?', 'Needs person row', 1], ['Needs person row', 'Log needs person'],
  ['Log needs person', 'Ask a person'],
]);

// ---------- W4 Invite composer ----------
W.W4 = wf('W4 Invite composer', [
  trigger(P(0, 0)),
  codeNode('Invite prompt', code('w4_invite_prompt.js'), P(1, 0)),
  gemini('Gemini invites', '$json.gemini_body', P(2, 0)),
  codeNode('Pick invite', code('w4_pick_invite.js'), P(3, 0)),
  exec('Deliver', 'DELIVER', P(4, 0)),
], [[TRIGGER, 'Invite prompt'], ['Invite prompt', 'Gemini invites'], ['Gemini invites', 'Pick invite'], ['Pick invite', 'Deliver']]);

// ---------- W6 Welcome + W7 first-week plan ----------
W.W6 = wf('W6 Welcome and first week', [
  trigger(P(0, 0)),
  codeNode('Welcome', code('w6_welcome.js'), P(1, 0)),
  NOT_SKIPPED('Not sent before?', P(2, 0)),
  exec('Deliver welcome', 'DELIVER', P(3, -1)),
  inline('Stitches gift (mock)', `// Production: POST to Soultied's API. Demo: the gift is recorded in this execution.
return { json: { granted: true, ...$('Welcome').item.json.gift_call } };`, P(3, 0)),
  inline('Place update', `return { json: $('Welcome').item.json.update };`, P(3, 1)),
  gsUpsert('Save place', 'places', 'place_id', P(4, 1)),
  inline('Plan input', `return { json: { place: $('Welcome').item.json.place } };`, P(4, -1)),
  codeNode('First-week plan', code('w7_first_week.js'), P(5, -1)),
  inline('Two plans', `const p = $json;
return ['builder', 'partner'].map(who => ({ json: { place: p.place, audience: who, type: 'plan', message: p.messages[who] } }));`, P(6, -1), 'all'),
  exec('Deliver plans', 'DELIVER', P(7, -1)),
], [
  [TRIGGER, 'Welcome'], ['Welcome', 'Not sent before?'], ['Not sent before?', 'Deliver welcome'], ['Not sent before?', 'Stitches gift (mock)'],
  ['Not sent before?', 'Place update'], ['Place update', 'Save place'], ['Deliver welcome', 'Plan input'], ['Plan input', 'First-week plan'],
  ['First-week plan', 'Two plans'], ['Two plans', 'Deliver plans'],
]);

// ---------- W6b Trial switch-on ----------
const ISSUE = src => `return $('Fill codes').first().json.codes.map(c => ({ json: { code: c, status: 'issued' } }));`;
W.W6B = wf('W6b Trial switch-on', [
  trigger(P(0, 0)),
  codeNode('Trial check', code('w6b_trial_unlock.js'), P(1, 0)),
  ifNode('Unlock?', '={{ $json.unlock }}', OP.isTrue, P(2, 0)),
  inline('Ask for a code', `return { json: { place_id: $json.place.place_id, code_type: 'plus_trial' } };`, P(3, 0)),
  exec('Vault (S4)', 'S4', P(4, 0)),
  codeNode('Fill codes', sub(code('fill_codes.js'), "const SOURCE_NODE = 'Limit offer';", "const SOURCE_NODE = 'Trial check';"), P(5, 0), 'all'),
  exec('Deliver', 'DELIVER', P(6, 0)),
  inline('Place update', `return [{ json: $('Trial check').first().json.update }];`, P(7, 0), 'all'),
  gsUpsert('Save place', 'places', 'place_id', P(8, 0)),
  inline('Issued codes', ISSUE(), P(6, 1), 'all'),
  gsUpsert('Mark issued', 'vault', 'code', P(7, 1), 'update'),
], [
  [TRIGGER, 'Trial check'], ['Trial check', 'Unlock?'], ['Unlock?', 'Ask for a code'], ['Ask for a code', 'Vault (S4)'], ['Vault (S4)', 'Fill codes'],
  ['Fill codes', 'Deliver'], ['Deliver', 'Place update'], ['Place update', 'Save place'], ['Fill codes', 'Issued codes'], ['Issued codes', 'Mark issued'],
]);

// ---------- W9 Limit → offer ----------
W.W9 = wf('W9 Limit offer', [
  trigger(P(0, 0)),
  codeNode('Limit offer', code('w9_limit_offer.js'), P(1, 0)),
  NOT_SKIPPED('Not on Plus?', P(2, 0)),
  ifNode('Codes needed?', '={{ $json.codes_needed.length > 0 }}', OP.isTrue, P(3, 0)),
  inline('Codes to issue', `const b = $json;
return b.codes_needed.map(t => ({ json: { place_id: b.place.place_id, code_type: t } }));`, P(4, -1), 'all'),
  exec('Vault (S4)', 'S4', P(5, -1)),
  codeNode('Fill codes', code('fill_codes.js'), P(6, -1), 'all'),
  exec('Deliver', 'DELIVER', P(7, 0)),
  inline('Place update', `return [{ json: $('Limit offer').first().json.update }];`, P(8, 0), 'all'),
  gsUpsert('Save place', 'places', 'place_id', P(9, 0)),
  inline('Issued codes', ISSUE(), P(7, -1), 'all'),
  gsUpsert('Mark issued', 'vault', 'code', P(8, -1), 'update'),
], [
  [TRIGGER, 'Limit offer'], ['Limit offer', 'Not on Plus?'], ['Not on Plus?', 'Codes needed?'], ['Codes needed?', 'Codes to issue'],
  ['Codes needed?', 'Deliver', 1], ['Codes to issue', 'Vault (S4)'], ['Vault (S4)', 'Fill codes'], ['Fill codes', 'Deliver'],
  ['Fill codes', 'Issued codes'], ['Issued codes', 'Mark issued'], ['Deliver', 'Place update'], ['Place update', 'Save place'],
]);

// ---------- W12 Win-back ----------
W.W12 = wf('W12 Win-back', [
  trigger(P(0, 0)),
  codeNode('Win-back', code('w12_winback.js'), P(1, 0)),
  NOT_SKIPPED('First time?', P(2, 0)),
  exec('Deliver', 'DELIVER', P(3, -1)),
  inline('Place update', `return { json: $('Win-back').item.json.update };`, P(3, 1)),
  gsUpsert('Save place', 'places', 'place_id', P(4, 1)),
], [[TRIGGER, 'Win-back'], ['Win-back', 'First time?'], ['First time?', 'Deliver'], ['First time?', 'Place update'], ['Place update', 'Save place']]);

// ---------- W0 Event intake ----------
const ROUTED = ['place_created', 'partner_joined', 'letter_opened', 'limit_reached', 'went_quiet'];
W.W0 = wf('W0 Event intake', [
  node('Webhook', 'n8n-nodes-base.webhook', 2.2, {
    httpMethod: 'POST', path: 'soultied/events', authentication: 'headerAuth', responseMode: 'responseNode',
    options: { allowedOrigins: 'http://localhost:5173,https://alokae02.github.io' },
  }, P(0, 0), { credentials: CRED.secret, webhookId: '67a41066-7cb2-4a01-803e-35d8761aad16' }),
  codeNode('Validate', code('w0_validate.js'), P(1, 0)),
  ifNode('Valid?', '={{ $json.valid }}', OP.isTrue, P(2, 0)),
  respond('Respond Invalid', '={{ JSON.stringify({ ok: false, errors: $json.errors }) }}', 400, P(3, 1)),
  gsRead('Find duplicate', 'events_log', [['dedupe_key', '={{ $json.dedupe_key }}']], P(3, 0)),
  ifNode('New?', '={{ $json.dedupe_key }}', OP.empty, P(4, 0)),
  respond('Respond duplicate', '{"ok": true, "duplicate": true}', 200, P(5, 1)),
  gsAppendManual('Log event', 'events_log', Object.fromEntries(HEAD.events_log.map(c => [c, `={{ $('Validate').item.json.${c} }}`])), P(5, 0)),
  gsRead('Get place', 'places', [['place_id', "={{ $('Validate').item.json.place_id }}"]], P(6, 0)),
  codeNode('Merge state', code('w0_merge_state.js'), P(7, 0)),
  gsUpsert('Save place', 'places', 'place_id', P(8, 0)),
  respond('Respond OK', "={{ JSON.stringify({ ok: true, duplicate: false, status: $('Merge state').item.json.status }) }}", 200, P(9, 0)),
  inline('Route payload', `const ev = $('Validate').item.json;
if (!${JSON.stringify(ROUTED)}.includes(ev.event)) return [];
return [{ json: { event: ev, place: $('Merge state').item.json } }];`, P(10, 0), 'all'),
  switchIdx('Route', ROUTED, '$json.event.event', P(11, 0)),
  exec('W4 Invite composer', 'W4', P(12, -2), false),
  exec('W6 Welcome', 'W6', P(12, -1), false),
  exec('W6b Trial switch-on', 'W6B', P(12, 0), false),
  exec('W9 Limit offer', 'W9', P(12, 1), false),
  exec('W12 Win-back', 'W12', P(12, 2), false),
], [
  ['Webhook', 'Validate'], ['Validate', 'Valid?'], ['Valid?', 'Find duplicate'], ['Valid?', 'Respond Invalid', 1],
  ['Find duplicate', 'New?'], ['New?', 'Log event'], ['New?', 'Respond duplicate', 1], ['Log event', 'Get place'],
  ['Get place', 'Merge state'], ['Merge state', 'Save place'], ['Save place', 'Respond OK'], ['Respond OK', 'Route payload'],
  ['Route payload', 'Route'], ['Route', 'W4 Invite composer', 0], ['Route', 'W6 Welcome', 1], ['Route', 'W6b Trial switch-on', 2],
  ['Route', 'W9 Limit offer', 3], ['Route', 'W12 Win-back', 4],
]);

// ---------- W5 Seat clock ----------
W.W5 = wf('W5 Seat clock (scheduler)', [
  schedule('Every 30 seconds', { field: 'seconds', secondsInterval: 30 }, P(0, 0)),
  gsRead('All places', 'places', [], P(1, -1), false),
  codeNode('Due nudges', code('w5_due_nudges.js'), P(2, -1), 'all'),
  inline('Clock update', FLATTEN, P(3, -2), 'all'),
  gsUpsert('Save clock', 'places', 'place_id', P(4, -2)),
  exec('Deliver', 'DELIVER', P(3, -1)),
  gsRead('Held messages', 'outbox', [['status', 'scheduled']], P(1, 1), false),
  inline('Due held', `const now = Date.now();
return $input.all().filter(i => i.json.send_at && Date.parse(i.json.send_at) <= now)
  .map(i => ({ json: { ...JSON.parse(i.json.payload_json), _row: i.json.msg_id } }));`, P(2, 1), 'all'),
  exec('Send (S5)', 'S5', P(3, 1)),
  inline('Mark sent late', `return $('Due held').all().map(i => ({ json: { msg_id: i.json._row, status: 'sent_late' } }));`, P(4, 1), 'all'),
  gsUpsert('Update outbox', 'outbox', 'msg_id', P(5, 1), 'update'),
], [
  ['Every 30 seconds', 'All places'], ['Every 30 seconds', 'Held messages'], ['All places', 'Due nudges'], ['Due nudges', 'Clock update'],
  ['Clock update', 'Save clock'], ['Due nudges', 'Deliver'], ['Held messages', 'Due held'], ['Due held', 'Send (S5)'], ['Send (S5)', 'Mark sent late'],
  ['Mark sent late', 'Update outbox'],
]);

// ---------- W8 Quiet-week watcher ----------
W.W8 = wf('W8 Quiet-week watcher', [
  schedule('Daily 6 PM', { field: 'days', triggerAtHour: 18 }, P(0, -1)),
  manual(P(0, 1)),
  gsRead('All places', 'places', [], P(1, 0), false),
  codeNode('Quiet watch', code('w8_quiet_watch.js'), P(2, 0), 'all'),
  inline('Flatten updates', FLATTEN, P(3, -1), 'all'),
  gsUpsert('Save places', 'places', 'place_id', P(4, -1)),
  switchIdx('Action', ['one_sided', 'quiet_nudge', 'went_quiet'], '$json.action', P(3, 1)),
  exec('Deliver', 'DELIVER', P(4, 0)),
  inline('Win-back input', `return { json: { place: $json.place } };`, P(4, 2)),
  exec('W12 Win-back', 'W12', P(5, 2), false),
], [
  ['Daily 6 PM', 'All places'], ['Run by hand', 'All places'], ['All places', 'Quiet watch'], ['Quiet watch', 'Flatten updates'],
  ['Flatten updates', 'Save places'], ['Quiet watch', 'Action'], ['Action', 'Deliver', 0], ['Action', 'Deliver', 1], ['Action', 'Win-back input', 2],
  ['Win-back input', 'W12 Win-back'],
]);

// ---------- W14 Telegram approvals ----------
W.W14 = wf('W14 Telegram approvals', [
  node('Telegram Trigger', 'n8n-nodes-base.telegramTrigger', 1.2, { updates: ['callback_query', 'message'], additionalFields: {} }, P(0, 0), { credentials: CRED.telegram, webhookId: id() }),
  codeNode('Parse button', code('w14_parse_callback.js'), P(1, 0)),
  switchIdx('Action', ['approve', 'reject', 'edit', 'start', 'hello', 'contact'], '$json.action', P(2, 0)),
  gsRead('Find draft', 'outbox', [['msg_id', '={{ $json.msg_id }}']], P(3, -1), false),
  ifNode('Public?', '={{ $json.audience }}', OP.equals, P(4, -1), 'public'),
  inline('Approved to post', `const p = $('Parse button').item.json;
return { json: { msg_id: p.msg_id, status: 'approved_to_post', approver: p.approver, approved_at: p.approved_at } };`, P(5, -2)),
  inline('Approved email', `const p = $('Parse button').item.json;
return { json: { msg_id: p.msg_id, status: 'approved', approver: p.approver, approved_at: p.approved_at } };`, P(5, -1)),
  gsUpsert('Save decision', 'outbox', 'msg_id', P(6, -1), 'update'),
  inline('Rebuild message', `const row = $('Find draft').item.json;
if (row.audience === 'public') return [];
let payload = {}; try { payload = JSON.parse(row.payload_json || '{}'); } catch { return []; }
return [{ json: { ...payload, brand_check: 'approved_by_person' } }];`, P(7, -1), 'all'),
  codeNode('Consent gate', code('s2_consent_gate.js'), P(8, -1), 'all'),
  ifNode('Send now?', '={{ $json.decision }}', OP.equals, P(9, -1), 'send_now'),
  exec('Send (S5)', 'S5', P(10, -1)),
  inline('Rejected', `const p = $('Parse button').item.json;
return { json: { msg_id: p.msg_id, status: 'rejected', approver: p.approver, approved_at: p.approved_at } };`, P(3, 1)),
  gsUpsert('Save rejection', 'outbox', 'msg_id', P(4, 1), 'update'),
  node('Answer', 'n8n-nodes-base.telegram', 1.2, {
    resource: 'callback', queryId: "={{ $('Parse button').item.json.callback_query_id }}",
    additionalFields: { text: "={{ $('Parse button').item.json.action === 'approve' ? 'Approved. Public replies: post it by hand from your own account.' : $('Parse button').item.json.action === 'reject' ? 'Rejected.' : 'Reply with: edit <msg_id>: your new text' }}" },
  }, P(7, 1), { credentials: CRED.telegram }),
  inline('Edited draft', `const p = $('Parse button').item.json;
if (!p.edited_text) return [];
return [{ json: { msg_id: p.msg_id, draft: p.edited_text, status: 'edited_by_person', approver: p.approver, approved_at: p.approved_at } }];`, P(3, 2), 'all'),
  gsUpsert('Save edit', 'outbox', 'msg_id', P(4, 2), 'update'),
  // a couple member pressed Start on their personal link: save their chat and send a curated welcome note
  gsRead('Find place', 'places', [['place_id', '={{ $json.place_id }}']], P(3, 4)),
  codeNode('Welcome note prompt', code('w14_tg_welcome.js'), P(4, 4)),
  codeNode('Pick note', code('w14_pick_note.js'), P(6, 4)),
  telegramPhoto('Send note', '={{ $json.chat_id }}', '$json.image_url', '$json.note', P(7, 4)),
  inline('Note place update', `return { json: $('Pick note').item.json.update };`, P(8, 3)),
  gsUpsert('Save chat id', 'places', 'place_id', P(9, 3)),
  inline('Note outbox row', `return { json: $('Pick note').item.json.outbox_row };`, P(8, 5)),
  gsAppendAuto('Log note', 'outbox', P(9, 5)),
  // plain /start (the link's id got lost): ask them to share their number, then match it to the phone typed at sign-up
  node('Ask for number', 'n8n-nodes-base.telegram', 1.2, {
    chatId: '={{ $json.chat_id }}',
    text: "={{ 'Hi ' + ($json.tg_first_name || 'there') + ', welcome to Soultied. To find your little room, tap the button below to share your number. We only use it to match the one you typed when you built your place.' }}",
    replyMarkup: 'replyKeyboard',
    replyKeyboard: { rows: [{ row: { buttons: [{ text: '📱 Share my number', additionalFields: { request_contact: true } }] } }] },
    replyKeyboardOptions: { resize_keyboard: true, one_time_keyboard: true },
    additionalFields: { appendAttribution: false },
  }, P(3, 6), { credentials: CRED.telegram }),
  gsRead('All places', 'places', [], P(3, 7), false),
  codeNode('Match phone', code('w14_match_phone.js'), P(4, 7), 'all'),
  ifNode('Found room?', '={{ $json.matched }}', OP.isTrue, P(5, 7)),
  node('No room found', 'n8n-nodes-base.telegram', 1.2, {
    chatId: '={{ $json.chat_id }}',
    text: "I couldn't find a room with that number yet. Build your place at Soultied with this same number, then tap Start here again.",
    additionalFields: { appendAttribution: false },
  }, P(6, 8), { credentials: CRED.telegram }),
], [
  ['Telegram Trigger', 'Parse button'], ['Parse button', 'Action'], ['Action', 'Find draft', 0], ['Action', 'Rejected', 1], ['Action', 'Edited draft', 2],
  ['Action', 'Find place', 3], ['Find place', 'Welcome note prompt'], ['Welcome note prompt', 'Pick note'],
  ['Pick note', 'Send note'], ['Send note', 'Note place update'], ['Note place update', 'Save chat id'], ['Send note', 'Note outbox row'], ['Note outbox row', 'Log note'],
  ['Action', 'Ask for number', 4], ['Action', 'All places', 5], ['All places', 'Match phone'], ['Match phone', 'Found room?'],
  ['Found room?', 'Welcome note prompt'], ['Found room?', 'No room found', 1],
  ['Find draft', 'Public?'], ['Public?', 'Approved to post'], ['Public?', 'Approved email', 1], ['Approved to post', 'Save decision'],
  ['Approved email', 'Save decision'], ['Save decision', 'Rebuild message'], ['Rebuild message', 'Consent gate'], ['Consent gate', 'Send now?'],
  ['Send now?', 'Send (S5)'], ['Rejected', 'Save rejection'], ['Save decision', 'Answer'], ['Save rejection', 'Answer'],
]);

// ---------- W1 Moment listener ----------
W.W1 = wf('W1 Moment listener', [
  manual(P(0, 0)),
  gsRead('Get new posts', 'find_inbox', [['status', 'new']], P(1, 0), false),
  inline('Classify prompt', `return { json: { gemini_body: { contents: [{ role: 'user', parts: [{ text: 'Classify this public post for Soultied (a shared pixel room for long-distance couples). Return ONLY JSON {"moment":"pre-departure|just apart|visa wait|settled|none","asks":string,"language":string,"likely_laptop":boolean,"couple_reachable":boolean,"uses_other_app":boolean,"risk":"none|grief|abuse|crisis","days_since_moment":number}.\\nPost: """' + $json.text + '"""' }] }], generationConfig: { responseMimeType: 'application/json' } } } };`, P(2, 0)),
  gemini('Classify', '$json.gemini_body', P(3, 0)),
  inline('Score', `const post = $('Get new posts').item.json;
let c = {}; try { c = JSON.parse($json.candidates[0].content.parts[0].text); } catch { c = { risk: 'crisis' }; }
if (c.risk && c.risk !== 'none') return { json: { ...post, do_not_reply: true, icp_score: 0, moment: c.moment || '' } };
let s = 0;
if (c.moment && c.moment !== 'none' && c.moment !== 'settled' && (c.days_since_moment ?? 999) <= 90) s += 3;
if (/watch|game|ritual|movie|show|together|set up/i.test((c.asks || '') + ' ' + post.text)) s += 2;
if (/^en/i.test(c.language || 'en')) s += 1;
if (c.likely_laptop) s += 1;
if (c.couple_reachable) s += 2;
if (!c.uses_other_app) s += 1;
return { json: { ...post, icp_score: s, moment: c.moment, do_not_reply: false } };`, P(4, 0)),
  ifNode('Reply?', '={{ !$json.do_not_reply && $json.icp_score >= 5 }}', OP.isTrue, P(5, 0)),
  inline('Skip post', `return { json: { post_url: $json.post_url, moment: $json.moment, icp_score: $json.icp_score, status: $json.do_not_reply ? 'skipped_do_not_reply' : 'skipped_low_score' } };`, P(6, 1)),
  gsUpsert('Save skipped', 'find_inbox', 'post_url', P(7, 1), 'update'),
  inline('Reply prompt', `const rules = $json.community_rules || 'none given';
return { json: { gemini_body: { contents: [{ role: 'user', parts: [{ text: 'Write a reply to this public post from someone in a long-distance relationship. Answer their actual question first with specific, kind, practical help. Mention Soultied (a little shared pixel room for couples: daily letters, games, movie nights) only if it truly helps, and then add "(I help build Soultied.)". Mention "if you build it together this weekend, you get 2 weeks of Plus" only if they are about to separate. Under 600 characters, warm and calm, no hype, no emojis in a row. Community rules you must follow: ' + rules + '. If self-promotion is not allowed, do not mention Soultied at all. Return ONLY JSON {"reply": string}.\\nPost: """' + $json.text + '"""' }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.7 } } } };`, P(6, -1)),
  gemini('Draft reply', '$json.gemini_body', P(7, -1)),
  inline('Reply text', `let t = ''; try { t = JSON.parse($json.candidates[0].content.parts[0].text).reply; } catch { t = ''; }
return { json: { text: t || '(draft failed, write this one by hand)', channel: 'reply', post: $('Score').item.json } };`, P(8, -1)),
  codeNode('Hard rules', code('s1_hard_rules.js'), P(9, -1)),
  gemini('Gemini critic', '$json.gemini_body', P(10, -1)),
  codeNode('Decide', code('s1_decide.js'), P(11, -1)),
  inline('Public draft row', `const d = $json; const post = d.post;
const n = String(post.post_url).split('/').filter(Boolean).pop().slice(-12);
return { json: { msg_id: 'fi_' + n + ':W1:reply:public', place_id: '', workflow: 'W1', audience: 'public', channel: post.source,
  draft: d.text, brand_check: d.brand_check, status: 'draft', reason: (d.reasons || []).join('; ').slice(0, 300), payload_json: JSON.stringify({ post_url: post.post_url }) } };`, P(12, -1)),
  gsAppendAuto('Log draft', 'outbox', P(13, -1)),
  inline('Inbox update', `const d = $('Decide').item.json;
return { json: { post_url: d.post.post_url, moment: d.post.moment, icp_score: d.post.icp_score, draft_reply: d.text, status: 'drafted' } };`, P(14, -2)),
  gsUpsert('Save inbox', 'find_inbox', 'post_url', P(15, -2), 'update'),
  telegram('Ask to approve', "={{ '📝 Reply draft (' + $('Public draft row').item.json.channel + ', score ' + $('Decide').item.json.post.icp_score + ', brand check ' + $('Public draft row').item.json.brand_check + ')\\n' + $('Decide').item.json.post.post_url + '\\n\\n' + $('Public draft row').item.json.draft }}", P(14, -1), BUTTONS("$('Public draft row').item.json.msg_id")),
], [
  ['Run by hand', 'Get new posts'], ['Get new posts', 'Classify prompt'], ['Classify prompt', 'Classify'], ['Classify', 'Score'], ['Score', 'Reply?'],
  ['Reply?', 'Reply prompt'], ['Reply?', 'Skip post', 1], ['Skip post', 'Save skipped'], ['Reply prompt', 'Draft reply'], ['Draft reply', 'Reply text'],
  ['Reply text', 'Hard rules'], ['Hard rules', 'Gemini critic'], ['Gemini critic', 'Decide'], ['Decide', 'Public draft row'],
  ['Public draft row', 'Log draft'], ['Log draft', 'Inbox update'], ['Inbox update', 'Save inbox'], ['Log draft', 'Ask to approve'],
]);

// ---------- W15 Scoreboard ----------
W.W15 = wf('W15 Scoreboard and memo', [
  schedule('Mondays 9 AM', { field: 'weeks', triggerAtDay: [1], triggerAtHour: 9 }, P(0, -1)),
  manual(P(0, 1)),
  gsRead('All places', 'places', [], P(1, 0), false),
  codeNode('Scoreboard', code('w15_scoreboard.js'), P(2, 0), 'all'),
  gemini('Gemini memo', '$json.memo_body', P(3, 0)),
  telegram('Send to founder', "={{ $('Scoreboard').item.json.text + '\\n\\n' + ($json.candidates?.[0]?.content?.parts?.[0]?.text || '(memo unavailable)') }}", P(4, 0)),
], [['Mondays 9 AM', 'All places'], ['Run by hand', 'All places'], ['All places', 'Scoreboard'], ['Scoreboard', 'Gemini memo'], ['Gemini memo', 'Send to founder']]);

// ---------- W16 Errors ----------
W.W16 = wf('W16 Errors', [
  node('Error Trigger', 'n8n-nodes-base.errorTrigger', 1, {}, P(0, 0)),
  telegram('Alert', "={{ '⚠️ ' + $json.workflow.name + ' failed at ' + ($json.execution.lastNodeExecuted || '?') + ': ' + ($json.execution.error?.message || 'unknown error') }}", P(1, 0)),
], [['Error Trigger', 'Alert']]);

// ---------- Delete my data ----------
const SORT = `return $input.all().filter(i => i.json.row_number).sort((a, b) => b.json.row_number - a.json.row_number);`;
W.DELETE = wf('Delete my data', [
  node('Webhook', 'n8n-nodes-base.webhook', 2.2, {
    httpMethod: 'POST', path: 'soultied/delete', authentication: 'headerAuth', responseMode: 'responseNode',
    options: { allowedOrigins: 'http://localhost:5173,https://alokae02.github.io' },
  }, P(0, 0), { credentials: CRED.secret, webhookId: id() }),
  respond('Respond', "={{ JSON.stringify({ ok: true, deleted: $json.body.place_id }) }}", 200, P(1, 0)),
  ...['places', 'events_log', 'outbox'].flatMap((tab, k) => [
    gsRead(`Find ${tab}`, tab, [['place_id', "={{ $('Webhook').item.json.body.place_id }}"]], P(2, k - 1), false),
    inline(`Bottom-up ${tab}`, SORT, P(3, k - 1), 'all'),
    gsDeleteRow(`Delete ${tab}`, tab, P(4, k - 1)),
  ]),
], [
  ['Webhook', 'Respond'],
  ...['places', 'events_log', 'outbox'].flatMap(tab => [['Respond', `Find ${tab}`], [`Find ${tab}`, `Bottom-up ${tab}`], [`Bottom-up ${tab}`, `Delete ${tab}`]]),
]);

// ---------- W17 Place sync (each browser asks: has my partner joined? did they answer today's letter?) ----------
W.W17 = wf('W17 Place sync', [
  node('Webhook', 'n8n-nodes-base.webhook', 2.2, {
    httpMethod: 'GET', path: 'soultied/place', authentication: 'headerAuth', responseMode: 'responseNode',
    options: { allowedOrigins: 'http://localhost:5173,https://alokae02.github.io' },
  }, P(0, 0), { credentials: CRED.secret, webhookId: id() }),
  gsRead('Find place', 'places', [['place_id', '={{ $json.query.place_id }}']], P(1, 0)),
  codeNode('Public view', code('w17_public_view.js'), P(2, 0)),
  respond('Respond', '={{ JSON.stringify($json) }}', 200, P(3, 0)),
], [['Webhook', 'Find place'], ['Find place', 'Public view'], ['Public view', 'Respond']]);

// ---------- W18 Watch-party bridge (the only moment the second seat is already filled) ----------
W.W18 = wf('W18 Watch-party bridge', [
  node('Webhook', 'n8n-nodes-base.webhook', 2.2, {
    httpMethod: 'POST', path: 'soultied/watch-party', authentication: 'headerAuth', responseMode: 'responseNode',
    options: { allowedOrigins: 'http://localhost:5173,https://alokae02.github.io' },
  }, P(0, 0), { credentials: CRED.secret, webhookId: id() }),
  codeNode('Bridge check', code('w18_bridge_check.js'), P(1, 0)),
  respond('Respond', "={{ JSON.stringify({ ok: true, eligible: $json.eligible, reasons: $json.reasons, in_extension_card: $json.in_extension_card, email_candidates: $json.email_candidates }) }}", 200, P(2, 0)),
  ifNode('Eligible?', '={{ $json.eligible }}', OP.isTrue, P(3, 0)),
  gsRead('Past bridge sends', 'outbox', [['place_id', "={{ $('Bridge check').item.json.pair_key }}"]], P(4, 0)),
  codeNode('Bridge message', code('w18_bridge_message.js'), P(5, 0), 'all'),
  exec('Deliver', 'DELIVER', P(6, 0)),
], [['Webhook', 'Bridge check'], ['Bridge check', 'Respond'], ['Respond', 'Eligible?'], ['Eligible?', 'Past bridge sends'], ['Past bridge sends', 'Bridge message'], ['Bridge message', 'Deliver']]);

mkdirSync(join(dir, 'workflows'), { recursive: true });
const ORDER = ['S5', 'S4', 'DELIVER', 'W4', 'W6', 'W6B', 'W9', 'W12', 'W0', 'W5', 'W8', 'W14', 'W1', 'W15', 'W16', 'DELETE', 'W17', 'W18'];
for (const k of ORDER) {
  writeFileSync(join(dir, 'workflows', `${k}.json`), JSON.stringify(W[k], null, 1));
  console.log(k.padEnd(8), W[k].name.padEnd(30), W[k].nodes.length, 'nodes', (JSON.stringify(W[k]).length / 1024).toFixed(1) + ' KB');
}
