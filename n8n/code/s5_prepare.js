// S5 · node "Prepare send"  (Code node in the S5 sub-workflow, Mode: Run Once for Each Item)
// Input $json: { place_id, workflow, step, who, email, name, subject, text, forward_text?, link?, ics? }
// Output: { msg_id, resend_body, outbox_row, telegram_text }
// Settings: DRY_RUN=true sends every email to TEST_INBOX instead of the real address. RESEND_FROM, SITE_URL.
// ---- settings (n8n Cloud blocks $env). Edit the values here, or create n8n Variables with the same
// names (Overview → Variables, if your plan has it) and they win over these. Keep this block identical in every node.
const ENV = { DRY_RUN: 'true', DRY_RUN_EMAIL: 'true', TEST_INBOX: 'you@example.com', CLOCK_SPEED: '720', QUIET_HOURS_OFF: 'true',
  SITE_URL: 'https://alokae02.github.io/soultied', RESEND_FROM: 'Soultied <onboarding@resend.dev>', TELEGRAM_APPROVERS: '' };
for (const k of Object.keys(ENV)) { try { const v = $vars[k]; if (v !== undefined && v !== null && v !== '') ENV[k] = String(v); } catch { /* no Variables */ } }
// ----
const DRY = ENV.DRY_RUN !== 'false';
const to = DRY ? ENV.TEST_INBOX : $json.email;
const msg_id = [$json.place_id, $json.workflow, $json.step, $json.who].join(':');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// one click, no login: the site reads these and sends prefs_changed to W0, which S2 checks before every send
const prefsLink = level => `${ENV.SITE_URL || ''}/?prefs=${level}&place=${encodeURIComponent($json.place_id)}&who=${encodeURIComponent($json.who)}`;
const para = s => esc(s).split(/\n{2,}/).map(p => `<p style="margin:0 0 14px;line-height:1.5">${p.replace(/\n/g, '<br>')}</p>`).join('');

// the room picture: one person with the seat saved before the partner joins, both on the couch after
const WAITING = ['invite', 'seat_nudge', 'seat_rescue', 'bridge'];
const image_url = `${ENV.SITE_URL || ''}/img/${WAITING.includes($json.type) ? 'room-waiting' : 'room-together'}.png`;

// the "forward card": a little paper card the builder forwards from their own WhatsApp
const card = $json.forward_text ? `
  <div style="background:#fff8ea;border:3px solid #2b1e1c;box-shadow:4px 4px 0 #2b1e1c;padding:16px 18px;margin:18px 0">
    <div style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#8e2f28;margin-bottom:8px">To forward</div>
    <div style="font-size:15px;line-height:1.5;color:#3a2a26">${esc($json.forward_text)}</div>
    ${$json.link ? `<div style="margin-top:12px"><a href="https://wa.me/?text=${encodeURIComponent($json.forward_text)}" style="display:inline-block;background:#5f8a5a;color:#fff4e2;text-decoration:none;padding:8px 14px;border:3px solid #2b1e1c;font-weight:bold">Send on WhatsApp</a></div>` : ''}
  </div>` : '';

const html = `<!doctype html><html><body style="margin:0;background:#ffffff;padding:24px 12px;font-family:'Pixelify Sans',ui-monospace,Menlo,monospace">
  <div style="max-width:520px;margin:0 auto;background:#f4e8d0;border:3px solid #2b1e1c;box-shadow:6px 6px 0 #d6c29c;padding:22px 24px;color:#3a2a26">
    <div style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#8e2f28">Soultied · your little place</div>
    <div style="height:3px;background:repeating-linear-gradient(90deg,#d6c29c 0 6px,transparent 6px 9px);margin:10px 0 16px"></div>
    <img src="${esc(image_url)}" width="472" alt="Your little room: a couch by the fire" style="display:block;width:100%;max-width:472px;height:auto;border:3px solid #2b1e1c;margin:0 0 16px;image-rendering:pixelated">
    ${DRY ? `<p style="font-size:12px;background:#eadbbd;padding:6px 8px">DRY RUN · would go to ${esc($json.email)} (${esc($json.who)})</p>` : ''}
    ${para($json.text)}
    ${card}
    ${$json.link && !$json.forward_text ? `<p><a href="${esc($json.link)}" style="color:#8e2f28;font-weight:bold">Open our place</a></p>` : ''}
    <p style="font-size:11px;color:#7a5a48;margin-top:18px">You get this because you said yes to emails about your place.
      <a href="${esc(prefsLink('fewer'))}" style="color:#7a5a48">Fewer messages</a> (only your invite, welcome and gifts) ·
      <a href="${esc(prefsLink('stop'))}" style="color:#7a5a48">Stop all</a></p>
  </div></body></html>`;

const resend_body = {
  from: ENV.RESEND_FROM || 'Soultied <onboarding@resend.dev>',
  to: [to],
  subject: (DRY ? '[DRY RUN] ' : '') + $json.subject,
  html,
  text: $json.text + ($json.forward_text ? `\n\nTo forward:\n${$json.forward_text}` : '') +
    `\n\nFewer messages: ${prefsLink('fewer')}\nStop all: ${prefsLink('stop')}`,
  // mail apps show their own "Unsubscribe" button from this header
  headers: { 'List-Unsubscribe': `<${prefsLink('stop')}>` },
  ...($json.ics ? { attachments: [{ filename: 'movie-night.ics', content: Buffer.from($json.ics).toString('base64') }] } : {}),
};

return {
  json: {
    msg_id,
    // the IF nodes after this read these two, so no other node needs the settings
    send_email: !DRY || ENV.DRY_RUN_EMAIL !== 'false',
    copy_to_telegram: DRY,
    resend_body,
    outbox_row: {
      msg_id, place_id: $json.place_id, workflow: $json.workflow, audience: $json.who, channel: 'email',
      draft: ($json.text + ($json.forward_text ? `

↪ ${$json.forward_text}` : '')).slice(0, 1000), // the forwarded note too, so the founder can read it in the Sheet
      brand_check: $json.brand_check || 'pass', status: 'sent',
      approver: 'template', approved_at: '', reason: DRY ? 'dry_run' : '', sent_at: new Date().toISOString(),
    },
    image_url,
    telegram_text: `📮 ${$json.workflow} → ${$json.who} (${$json.name})\n${$json.subject}\n\n${$json.text}${$json.forward_text ? `\n\n↪ ${$json.forward_text}` : ''}`,
  },
};
