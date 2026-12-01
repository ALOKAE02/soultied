// W15 · node "Scoreboard"  (Code node, Mode: Run Once for All Items) — Mondays 9 AM.
// Input: every `places` row. Output: one item with a text table (for Telegram) and the numbers (for the Gemini memo).
// ---- settings (n8n Cloud blocks $env). Edit the values here, or create n8n Variables with the same
// names (Overview → Variables, if your plan has it) and they win over these. Keep this block identical in every node.
const ENV = { DRY_RUN: 'true', DRY_RUN_EMAIL: 'true', TEST_INBOX: 'you@example.com', CLOCK_SPEED: '720', QUIET_HOURS_OFF: 'true',
  SITE_URL: 'https://alokae02.github.io/soultied', RESEND_FROM: 'Soultied <onboarding@resend.dev>', TELEGRAM_APPROVERS: '' };
for (const k of Object.keys(ENV)) { try { const v = $vars[k]; if (v !== undefined && v !== null && v !== '') ENV[k] = String(v); } catch { /* no Variables */ } }
// ----
const SPEED = Number(ENV.CLOCK_SPEED || 1);
const HR = 3600e3 / SPEED;
const rows = $input.all().map(i => i.json).filter(r => r.place_id);
const groups = {};
const add = (key, r) => {
  const g = groups[key] = groups[key] || { places: 0, invited: 0, seat24: 0, seat48: 0, seat72: 0, seat7d: 0, week2: 0, trial: 0, plus: 0, referred: 0 };
  g.places++;
  if (r.invite_shared_at) g.invited++;
  const h = r.partner_joined_at && r.invite_shared_at ? (Date.parse(r.partner_joined_at) - Date.parse(r.invite_shared_at)) / HR : null;
  if (h !== null) { if (h <= 24) g.seat24++; if (h <= 48) g.seat48++; if (h <= 72) g.seat72++; if (h <= 168) g.seat7d++; }
  if (['habit', 'active', 'plus', 'won_back'].includes(r.status)) g.week2++;
  if (r.plus_status === 'trial') g.trial++;
  if (r.plus_status === 'plus') g.plus++;
  if (r.source === 'referral') g.referred++;
};
for (const r of rows) { add('all', r); add('src:' + (r.source || 'direct'), r); add('cohort:' + (r.cohort || '?'), r); }
const pct = (a, b) => (b ? Math.round(100 * a / b) + '%' : '-');
const lines = Object.entries(groups).sort().map(([k, g]) =>
  `${k.padEnd(18)} ${String(g.places).padStart(3)} places · seat 48h ${pct(g.seat48, g.invited).padStart(4)} · 7d ${pct(g.seat7d, g.invited).padStart(4)} · wk2 ${g.week2} · plus ${g.plus}`);
const text = `🏠 Soultied scoreboard\nWhole couples, not sign-ups.\n\n${lines.join('\n')}`;
return [{ json: { text, groups, total: rows.length,
  memo_body: {
    contents: [{ role: 'user', parts: [{ text: `You write a 150-word Monday memo for Soultied's founder. Plain, warm, specific. Cover: what moved, which source made whole couples (seated within 72 h), three suggested actions, and the next invite A/B test. Numbers (JSON): ${JSON.stringify(groups)}` }] }],
    generationConfig: { temperature: 0.4 },
  } } }];
