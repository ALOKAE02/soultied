import { CONFIG, EVENTS, COUNTRIES, LETTERS, SERVICES, GAMES, ESCAPE_ROOMS } from './config.js?v=5';
import { Room, lookFor } from './room.js?v=5';
import { emit, send, buildPayload, settings, saveSettings, onLog, clearLog, lastSent, isoNow, deviceType } from './events.js?v=5';
import { runMock } from './mock.js?v=5';

// ---------------------------------------------------------------------------
// tiny helpers
// ---------------------------------------------------------------------------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = p => p + '_' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
const store = {
  get(k, f) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : f; } catch { return f; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};
const todayKey = tz => new Intl.DateTimeFormat('en-CA', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const monthKey = () => new Date().toISOString().slice(0, 7);
function fmtLocal(iso, tz, opts = { weekday: 'long', hour: 'numeric', minute: '2-digit' }) {
  try { return new Intl.DateTimeFormat('en-US', { ...opts, timeZone: tz || undefined }).format(new Date(iso)); }
  catch { return new Date(iso).toLocaleString(); }
}
function guessTz() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    return { 'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Asia/Katmandu': 'Asia/Kathmandu' }[tz] || tz;
  } catch { return ''; }
}
function guessCountry(tz) {
  const hit = COUNTRIES.find(c => c[2] === tz);
  if (hit) return hit[0];
  if (/Kolkata|Calcutta/.test(tz)) return 'IN';
  if (/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax)/.test(tz)) return 'CA';
  if (/^America\//.test(tz)) return 'US';
  if (/^Australia\//.test(tz)) return 'AU';
  return 'IN';
}
const tzFor = cc => (COUNTRIES.find(c => c[0] === cc) || [])[2] || '';
// keeps + and digits; 8 to 15 digits is a real phone number (E.164), anything else counts as empty
function cleanPhone(raw) {
  const s = String(raw || '').trim().replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
  const digits = s.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? s : '';
}
const tgLink = (placeId, role) => `https://t.me/${CONFIG.TELEGRAM_BOT}?start=${encodeURIComponent(placeId + (role === 'partner' ? '-p' : '-b'))}`;
function telegramBox(p, role) {
  const u = p[role];
  if (!u?.telegram || !CONFIG.TELEGRAM_BOT) return '';
  return `<div class="offer px-inset"><svg class="ic pixelated" viewBox="0 0 8 8"><path fill="#3b8ed6" d="M0 3h1V2h2V1h2V0h3v2H7v2H6v2H5v2H4V6H3V5H2V4H0z"/></svg><div class="small">
    <b>Your welcome note is waiting on Telegram.</b> Tap below and press <b>Start</b>. If the bot asks, tap <b>Share my number</b> so it can match the number you gave us. Telegram only lets a bot write to you after that first tap, so we never message you out of the blue.
    <div class="btnrow" style="margin-top:.6em"><a class="px-btn px-btn--small" href="${esc(tgLink(p.place_id, role))}" target="_blank" rel="noopener" data-tg>Open Telegram</a></div></div></div>`;
}
const first = n => (n || '').trim().split(/\s+/)[0] || n;

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false; t.classList.remove('px-pop'); void t.offsetWidth; t.classList.add('px-pop');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}

// ---------------------------------------------------------------------------
// state: one place per couple, kept in this browser (two tabs = two people)
// ---------------------------------------------------------------------------
const PLACES = 'soultied.places', CURRENT = 'soultied.current', TOUCH = 'soultied.firsttouch';
const params = new URLSearchParams(location.search);

// first-touch attribution: ?src=reddit&ref=place_x is kept from the first visit
const touch = store.get(TOUCH, null) || (() => {
  const t = { source: params.get('src') || (document.referrer ? 'referral_web' : 'direct'), ref: params.get('ref') || '', landed_at: isoNow() };
  store.set(TOUCH, t); return t;
})();

function places() { return store.get(PLACES, {}); }
function getPlace(id) { return places()[id] || null; }
function savePlace(p) { const all = places(); all[p.place_id] = p; store.set(PLACES, all); }
// who is playing is kept per tab (sessionStorage), so the builder and the partner
// can each have a tab open in the same browser for the demo
function current() {
  try { const s = sessionStorage.getItem(CURRENT); if (s) return JSON.parse(s); } catch { /* ignore */ }
  return store.get(CURRENT, null);
}
function setCurrent(c) {
  try { c ? sessionStorage.setItem(CURRENT, JSON.stringify(c)) : sessionStorage.removeItem(CURRENT); } catch { /* ignore */ }
  c ? store.set(CURRENT, c) : store.del(CURRENT);
}

function me(place) { const c = current(); return c && place ? place[c.as] : null; }
function other(place) { const c = current(); return c && place ? place[c.as === 'builder' ? 'partner' : 'builder'] : null; }
function otherName(place) { const o = other(place); return o ? first(o.name) : first(place.partner_name || 'your person'); }

function status(p) {
  if (p.plus?.plan && p.plus.plan !== 'trial') return 'plus';
  if (p.quiet) return 'quiet';
  if (p.partner) return 'seated';
  if (p.invite_shared_at) return 'invite_shared';
  return 'created';
}

function fireLit(p) {
  if (!p || !p.partner) return false;
  const day = p.letters?.[todayKey(p.builder?.timezone)] || {};
  return !!(day.builder && day.partner);
}

function ctxFor(place, role) {
  const user = place[role];
  return { place, user };
}

// ---------------------------------------------------------------------------
// room
// ---------------------------------------------------------------------------
const room = new Room($('#room'));
room.onHotspot(id => {
  const p = getPlace(current()?.place_id);
  if (!p) return;
  if (id === 'letter' || id === 'fire') openPanel('letters');
  else if (id === 'seat-partner') openPanel(p.partner ? 'us' : 'invite');
  else if (id === 'lamp') openPanel('watch');
  else if (id === 'games') openPanel('games');
  else if (id === 'pet') toast(`Biscuit purrs. ${p.partner ? 'Both of you are home.' : `Biscuit is saving a spot for ${otherName(p)}.`}`);
  else if (id === 'partner' || id === 'builder') openPanel('us');
});

function syncRoom() {
  const p = getPlace(current()?.place_id);
  if (!p) { room.set({ builder: null, partner: null, fire: 'embers', letterWaiting: true, bubble: null }); return; }
  const day = p.letters?.[todayKey(p.builder?.timezone)] || {};
  const c = current();
  room.set({
    builder: p.builder ? { name: p.builder.name, look: lookFor(p.builder.name, 'builder') } : null,
    partner: p.partner ? { name: p.partner.name, look: lookFor(p.partner.name, 'partner') } : null,
    fire: fireLit(p) ? 'lit' : 'embers',
    letterWaiting: !day[c?.as],
    bubble: !p.partner,
  });
}

// ---------------------------------------------------------------------------
// layer rendering
// ---------------------------------------------------------------------------
const layer = $('#layer');
function show(html, { dim = true, left = false } = {}) {
  layer.className = 'layer' + (dim ? ' dim' : '') + (left ? ' left' : '');
  layer.innerHTML = html;
  const card = layer.firstElementChild;
  if (card) card.classList.add('px-pop');
  layer.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closePanel));
  const focusable = layer.querySelector('[autofocus]') || layer.querySelector('input, button');
  if (focusable) setTimeout(() => focusable.focus({ preventScroll: true }), 30);
}
function closePanel() { layer.innerHTML = ''; layer.className = 'layer'; }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && layer.innerHTML && current()) closePanel(); });

function head(eyebrow, title) {
  return `<div class="card-head"><div><div class="eyebrow">${esc(eyebrow)}</div><h2>${esc(title)}</h2></div>
    <button class="px-btn px-btn--paper px-btn--small close" data-close aria-label="Close">✕</button></div><div class="px-divider"></div>`;
}

function countryOptions(sel) {
  return COUNTRIES.map(([cc, name]) => `<option value="${cc}" ${cc === sel ? 'selected' : ''}>${esc(name)}</option>`).join('');
}

// ---------------------------------------------------------------------------
// 1. onboarding: sign up + build the place  → signed_up, place_created
// ---------------------------------------------------------------------------
function renderOnboarding() {
  const tz = guessTz(), cc = guessCountry(tz);
  show(`
  <form class="card px-box px-shadow" id="signup" novalidate>
    <div class="eyebrow">A little place for two</div>
    <h1>Opening the door…</h1>
    <p class="muted">Build a cosy room for you and your person. A letter to open together each day, games for two, and movie nights on the couch.</p>
    <div class="px-divider"></div>
    <div class="stack">
      <div class="grid2">
        <label class="field"><span class="px-label">Your name</span><input class="px-input" name="name" required autocomplete="given-name" placeholder="Aanya" autofocus></label>
        <label class="field"><span class="px-label">Your person's name</span><input class="px-input" name="partner_name" required placeholder="Rohan"></label>
      </div>
      <div class="grid2">
        <label class="field"><span class="px-label">Email</span><input class="px-input" type="email" name="email" required autocomplete="email" placeholder="you@example.com"></label>
        <label class="field"><span class="px-label">Phone (for Telegram)</span><input class="px-input" type="tel" name="phone" autocomplete="tel" inputmode="tel" placeholder="+91 98765 43210"></label>
      </div>
      <div class="grid2">
        <label class="field"><span class="px-label">Where you are</span><select class="px-input" name="country">${countryOptions(cc)}</select></label>
        <label class="field"><span class="px-label">Your time zone</span><input class="px-input" name="timezone" value="${esc(tz)}" placeholder="Asia/Kolkata"></label>
      </div>
      <label class="field"><span class="px-label">One line for your person (optional)</span><textarea class="px-input" name="line" maxlength="140" placeholder="I miss our Sunday chai."></textarea></label>
      <label class="px-check"><input type="checkbox" name="telegram" checked> Send me a welcome note on Telegram. You'll tap Start once; we never message anyone who hasn't.</label>
      <label class="px-check"><input type="checkbox" name="consent_email" checked> Email me about our place: letters, movie nights and the odd gentle reminder. Never more than one a day.</label>
      <label class="px-check"><input type="checkbox" name="consent_push"> Send reminders to this device too.</label>
      <p class="small muted" id="err" role="alert"></p>
      <button class="px-btn px-btn--sage px-btn--wide" type="submit">Build our place</button>
      <p class="small muted">Free to start. Your person joins from a link you send them yourself; we never message them before they say hello.</p>
    </div>
  </form>`, { dim: false, left: true });
  const form = $('#signup');
  form.country.addEventListener('change', () => { form.timezone.value = tzFor(form.country.value) || form.timezone.value; });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const f = new FormData(form);
    const name = f.get('name').trim(), partner_name = f.get('partner_name').trim(), email = f.get('email').trim();
    if (!name || !partner_name || !/^\S+@\S+\.\S+$/.test(email)) { $('#err').textContent = 'Add both names and an email so we can keep your place for you.'; return; }
    const phone = cleanPhone(f.get('phone'));
    if (f.get('telegram') && !phone) { $('#err').textContent = 'Add your phone number for the Telegram welcome, or untick it.'; return; }
    const user = {
      user_id: uid('u'), role: 'builder', name, email, phone, telegram: !!f.get('telegram'),
      country: f.get('country'), timezone: f.get('timezone').trim(),
      consent: { email: !!f.get('consent_email'), push: !!f.get('consent_push') }, device: deviceType(),
    };
    const place = {
      place_id: uid('pl'), source: touch.source, ref: touch.ref, channel: 'web',
      created_at: isoNow(), builder: user, partner: null, partner_name, line: f.get('line').trim(),
      letters: {}, movie_nights: {}, bonus_nights: 0, plus: null, quiet: false, codes: [],
    };
    savePlace(place);
    setCurrent({ place_id: place.place_id, as: 'builder' });
    syncRoom();
    const ctx = ctxFor(place, 'builder');
    await emit('signed_up', { ...ctx, props: { landed_at: touch.landed_at, ref: touch.ref } });
    await emit('place_created', { ...ctx, props: { partner_name, line: place.line, ref: touch.ref, letter_question: todaysLetter().q } });
    renderRoomChrome();
    openPanel('invite');
  });
}

// ---------------------------------------------------------------------------
// 2. invite: the builder shares a link  → invite_shared
// ---------------------------------------------------------------------------
function inviteLink(p) {
  const u = new URL(location.href.split('?')[0].split('#')[0]);
  u.searchParams.set('join', p.place_id);
  u.searchParams.set('from', first(p.builder.name));
  u.searchParams.set('pn', first(p.partner_name));
  u.searchParams.set('src', 'invite');
  return u.toString();
}
function inviteText(p) {
  const q = todaysLetter().q;
  return `${first(p.partner_name)}, I made us a little place. I'm on the couch, the fire's waiting, and our cat Biscuit still needs a name. I answered today's question ("${q}"). Come answer yours: ${inviteLink(p)}`;
}
async function markShared(p, how) {
  if (p.invite_shared_at) return;
  p.invite_shared_at = isoNow();
  savePlace(p);
  await emit('invite_shared', { ...ctxFor(p, 'builder'), props: { how, partner_name: p.partner_name, invite_url: inviteLink(p), gift_deadline: new Date(Date.parse(p.invite_shared_at) + 48 * 3600e3).toISOString() } });
  renderHud();
}

function panelInvite(p) {
  const tz = p.builder.timezone;
  const pn = first(p.partner_name);
  const deadline = p.invite_shared_at ? new Date(Date.parse(p.invite_shared_at) + 48 * 3600e3) : null;
  const open = deadline && deadline > new Date();
  const giftLine = !p.invite_shared_at
    ? `Send it now: if ${esc(pn)} joins within 48 hours, Plus is on us for 2 weeks, for both of you.`
    : open
      ? `The 48-hour gift is open until <b>${esc(fmtLocal(deadline.toISOString(), tz))}</b> your time. If ${esc(pn)} joins by then, you both get 2 weeks of Plus.`
      : `The 48-hour gift has closed, but the seat is still saved. No rush.`;
  return `<div class="card px-box px-shadow">
    ${head('Our little place', `Save a seat for ${pn}`)}
    ${telegramBox(p, 'builder')}
    <p>You're on the couch. ${esc(pn)}'s seat is the empty one next to you. Send them this link from your own WhatsApp or messages. We never message them ourselves.</p>
    <div class="offer px-inset"><svg class="ic pixelated" viewBox="0 0 7 6"><path fill="#b8433a" d="M1 0h2v1H1zM4 0h2v1H4zM0 1h7v2H0zM1 3h5v1H1zM2 4h3v1H2zM3 5h1v1H3z"/></svg><div class="small">${giftLine}</div></div>
    <label class="px-label" for="invLink">Their link</label>
    <div class="linkbox"><input id="invLink" class="px-input" readonly value="${esc(inviteLink(p))}"><button class="px-btn px-btn--small" id="copyLink" type="button">Copy</button></div>
    <label class="px-label" for="invMsg">A message you can send</label>
    <textarea id="invMsg" class="px-input" rows="4">${esc(inviteText(p))}</textarea>
    <div class="btnrow">
      <a class="px-btn px-btn--sage" id="waShare" href="https://wa.me/?text=${encodeURIComponent(inviteText(p))}" target="_blank" rel="noopener">Send on WhatsApp</a>
      <button class="px-btn px-btn--paper" id="copyMsg" type="button">Copy message</button>
      <a class="px-link small" id="openSeat" href="${esc(inviteLink(p))}" target="_blank" rel="noopener" style="align-self:center">Open ${esc(pn)}'s page in a new tab (demo)</a>
    </div>
    ${p.invite_shared_at ? `<p class="small muted" style="margin-top:1em">Invite shared ${esc(fmtLocal(p.invite_shared_at, tz, { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}.</p>` : ''}
  </div>`;
}
function wireInvite(p) {
  const copy = async (text, how) => {
    try { await navigator.clipboard.writeText(text); toast('Copied. Paste it to ' + first(p.partner_name) + '.'); } catch { toast('Select the text and copy it.'); }
    await markShared(p, how); openPanel('invite');
  };
  $('#copyLink').onclick = () => copy($('#invLink').value, 'copy_link');
  $('#copyMsg').onclick = () => copy($('#invMsg').value, 'copy_message');
  $('#waShare').addEventListener('click', () => { markShared(p, 'whatsapp').then(() => openPanel('invite')); });
  $('#openSeat').addEventListener('click', () => { markShared(p, 'demo_tab').then(() => openPanel('invite')); });
}

// ---------------------------------------------------------------------------
// 3. partner page (?join=…): phone first, one card, one button  → partner_joined, letter_opened
// ---------------------------------------------------------------------------
function renderJoin() {
  document.body.classList.add('join');
  const placeId = params.get('join');
  const from = params.get('from') || 'Your person';
  const pn = params.get('pn') || '';
  let p = getPlace(placeId);
  // a different device: make a shell of the place from the link
  if (!p) {
    p = { place_id: placeId, source: 'invite', channel: 'web', created_at: isoNow(), builder: { user_id: 'u_builder', role: 'builder', name: from, timezone: '', country: '' }, partner: null, partner_name: pn, letters: {}, movie_nights: {}, bonus_nights: 0, plus: null, codes: [], shell: true };
  }
  if (p.partner && current()?.place_id === placeId && current().as === 'partner') {
    document.body.classList.remove('join');
    history.replaceState(null, '', location.pathname);
    return boot();
  }
  room.set({ builder: { name: p.builder.name, look: lookFor(p.builder.name, 'builder') }, partner: null, fire: 'embers', letterWaiting: true, bubble: true });
  const L = todaysLetter();
  const tz = guessTz(), cc = guessCountry(tz);
  const already = p.partner;
  show(`
  <form class="card px-box px-shadow" id="join" novalidate>
    <div class="eyebrow">${esc(first(from))} saved you a seat</div>
    <h1>Come sit on the couch.</h1>
    ${already ? `<p class="muted">Someone already took this seat. If that was you on another device, you're all set.</p>` : ''}
    <p>${esc(first(from))} made you two a little place and answered today's question. Answer yours to see theirs.</p>
    <div class="px-divider"></div>
    <div class="eyebrow">Today's letter</div>
    <h2>${esc(L.q)}</h2>
    <div class="options">${L.a.map((a, i) => `<button type="button" class="px-option" data-ans="${i}" aria-pressed="false">${esc(a)}</button>`).join('')}</div>
    <div class="stack">
      <div class="grid2">
        <label class="field"><span class="px-label">Your name</span><input class="px-input" name="name" value="${esc(pn)}" required autocomplete="given-name"></label>
        <label class="field"><span class="px-label">Email</span><input class="px-input" type="email" name="email" required autocomplete="email" placeholder="you@example.com"></label>
      </div>
      <div class="grid2">
        <label class="field"><span class="px-label">Phone (for Telegram)</span><input class="px-input" type="tel" name="phone" autocomplete="tel" inputmode="tel" placeholder="+1 416 555 0123"></label>
        <label class="field"><span class="px-label">Where you are</span><select class="px-input" name="country">${countryOptions(cc)}</select></label>
      </div>
      <label class="field"><span class="px-label">Your time zone</span><input class="px-input" name="timezone" value="${esc(tz)}"></label>
      <label class="px-check"><input type="checkbox" name="telegram" checked> Send me a welcome note on Telegram (you tap Start once).</label>
      <label class="px-check"><input type="checkbox" name="consent_email" checked> Email me about our place. Never more than one a day.</label>
      <label class="px-check"><input type="checkbox" name="consent_push"> Send reminders to this device too.</label>
      <p class="small muted" id="err" role="alert"></p>
      <button class="px-btn px-btn--sage px-btn--wide" type="submit" ${already ? 'disabled' : ''}>Take my seat</button>
      <p class="small muted">No app, no extension. It works right here in your browser.</p>
    </div>
  </form>`, { dim: false });
  let pick = null;
  layer.querySelectorAll('[data-ans]').forEach(b => b.addEventListener('click', () => {
    layer.querySelectorAll('[data-ans]').forEach(x => x.setAttribute('aria-pressed', 'false'));
    b.setAttribute('aria-pressed', 'true'); pick = +b.dataset.ans;
  }));
  const form = $('#join');
  form.country.addEventListener('change', () => { form.timezone.value = tzFor(form.country.value) || form.timezone.value; });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const f = new FormData(form);
    const name = f.get('name').trim(), email = f.get('email').trim();
    if (pick === null) { $('#err').textContent = 'Pick an answer first. That is how you see theirs.'; return; }
    if (!name || !/^\S+@\S+\.\S+$/.test(email)) { $('#err').textContent = 'Add your name and email to keep your seat.'; return; }
    const phone = cleanPhone(f.get('phone'));
    if (f.get('telegram') && !phone) { $('#err').textContent = 'Add your phone number for the Telegram welcome, or untick it.'; return; }
    const fresh = getPlace(placeId) || p;
    fresh.partner = {
      user_id: uid('u'), role: 'partner', name, email, phone, telegram: !!f.get('telegram'),
      country: f.get('country'), timezone: f.get('timezone').trim(),
      consent: { email: !!f.get('consent_email'), push: !!f.get('consent_push') }, device: deviceType(),
    };
    fresh.partner_joined_at = isoNow();
    const day = todayKey(fresh.builder.timezone);
    fresh.letters = fresh.letters || {};
    fresh.letters[day] = { ...(fresh.letters[day] || {}), partner: L.a[pick] };
    savePlace(fresh);
    setCurrent({ place_id: placeId, as: 'partner' });
    const hours = fresh.invite_shared_at ? +((Date.parse(fresh.partner_joined_at) - Date.parse(fresh.invite_shared_at)) / 3600e3).toFixed(2) : null;
    const ctx = ctxFor(fresh, 'partner');
    await emit('partner_joined', { ...ctx, props: { builder_user_id: fresh.builder.user_id, builder_name: fresh.builder.name, hours_since_invite: hours, ref: params.get('ref') || '' } });
    await emit('letter_opened', { ...ctx, props: { letter_date: day, question: L.q, answer: L.a[pick] } });
    document.body.classList.remove('join');
    history.replaceState(null, '', location.pathname);
    boot();
    toast(`You're both home. ${first(fresh.builder.name)} is on the couch.`);
    if (fresh.partner.telegram) {
      show(`<div class="card px-box px-shadow">${head('Welcome home', `Hi ${first(name)}`)}${telegramBox(getPlace(placeId), 'partner')}</div>`);
    }
  });
}

// ---------------------------------------------------------------------------
// panels
// ---------------------------------------------------------------------------
function todaysLetter() {
  const d = new Date(); const n = Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 864e5);
  return LETTERS[n % LETTERS.length];
}

function panelLetters(p) {
  const L = todaysLetter(), c = current(), day = todayKey(p.builder.timezone);
  const d = p.letters?.[day] || {};
  const mine = d[c.as], theirs = d[c.as === 'builder' ? 'partner' : 'builder'];
  const dateLabel = fmtLocal(new Date().toISOString(), me(p).timezone, { weekday: 'long', month: 'long', day: 'numeric' });
  const past = Object.entries(p.letters || {}).filter(([k]) => k !== day).slice(-5).reverse();
  return `<div class="card px-box px-shadow">
    ${head(dateLabel, 'Letters')}
    <div class="eyebrow">Today's question</div>
    <h2>${esc(L.q)}</h2>
    <div class="options">${L.a.map(a => `<button class="px-option" data-ans="${esc(a)}" aria-pressed="${mine === a}" ${mine ? 'disabled' : ''}>${esc(a)}${mine === a ? ' <span class="px-tag">you</span>' : ''}</button>`).join('')}</div>
    ${mine ? (theirs
      ? `<div class="answer px-inset"><b>${esc(otherName(p))}</b> said <b>${esc(theirs)}</b>.</div><p class="small muted">You both opened today's letter, so the fire's lit tonight.</p>`
      : `<div class="answer px-inset">Your answer is in. ${esc(otherName(p))}'s shows up here when they open theirs.</div>
         <p class="small muted">${p.partner ? 'The fire lights when you both show up today.' : `${esc(otherName(p))} hasn't found the couch yet. <button class="px-link" data-go="invite">Send the invite</button>`}</p>`)
      : `<p class="small muted">Pick one. ${p.partner ? 'You see their answer once you have both answered.' : ''}</p>`}
    ${past.length ? `<div class="px-divider"></div><div class="eyebrow">Past letters</div><div class="list" style="margin-top:.5em">${past.map(([k, v]) => `<div class="item px-inset small"><span>${esc(k)}</span><span>${v.builder ? '✉' : '·'} ${v.partner ? '✉' : '·'}</span></div>`).join('')}</div>` : ''}
  </div>`;
}
function wireLetters(p) {
  layer.querySelectorAll('[data-ans]').forEach(b => b.addEventListener('click', async () => {
    const c = current(), day = todayKey(p.builder.timezone), L = todaysLetter();
    p.letters = p.letters || {};
    p.letters[day] = { ...(p.letters[day] || {}), [c.as]: b.dataset.ans };
    p.quiet = false;
    savePlace(p); syncRoom(); renderHud();
    openPanel('letters');
    await emit('letter_opened', { ...ctxFor(p, c.as), props: { letter_date: day, question: L.q, answer: b.dataset.ans, both_opened_today: fireLit(p) } });
    if (fireLit(p)) toast('You both showed up today. The fire is lit.');
  }));
  layer.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => openPanel(b.dataset.go)));
}

function nightsUsed(p) { return p.movie_nights?.[monthKey()] || 0; }
function onPlus(p) {
  if (!p.plus) return false;
  if (p.plus.plan === 'trial') return Date.parse(p.plus.until) > Date.now();
  return true;
}
function panelWatch(p) {
  const used = nightsUsed(p), free = CONFIG.FREE_MOVIE_NIGHTS, plus = onPlus(p);
  const meter = Array.from({ length: free }, (_, i) => `<span class="${i < used ? 'used' : ''}"></span>`).join('') + Array.from({ length: p.bonus_nights || 0 }, () => '<span class="bonus" title="Bonus night"></span>').join('');
  return `<div class="card px-box px-shadow">
    ${head('The living room', 'Watch together')}
    <p>Press play together, wherever you both are. Camera bubbles on the couch, one shared remote.</p>
    ${plus ? `<p><span class="px-tag px-tag--sage">Plus</span> Every night is a movie night.</p>`
      : `<div class="small muted">Movie nights this month: ${Math.min(used, free)} of ${free} free${p.bonus_nights ? ` · ${p.bonus_nights} bonus night on us` : ''}</div><div class="meter">${meter}</div>`}
    <div class="px-divider"></div>
    <label class="px-label">Where are you watching?</label>
    <div class="options" style="grid-template-columns:repeat(3,1fr)">${SERVICES.map((s, i) => `<button class="px-option" data-svc="${s.id}" aria-pressed="${i === 0}">${esc(s.name)}${s.beta ? ' <span class="px-tag">beta</span>' : ''}</button>`).join('')}</div>
    <label class="field"><span class="px-label">What are you watching? (optional)</span><input class="px-input" id="title" placeholder="A cosy mystery"></label>
    <div class="btnrow"><button class="px-btn px-btn--sage" id="startNight">Start movie night</button></div>
    ${!p.partner ? `<p class="small muted">Tip: movie nights are better with ${esc(otherName(p))} on the couch. <button class="px-link" data-go="invite">Send the invite</button></p>` : ''}
    <div id="limit"></div>
  </div>`;
}
function wireWatch(p) {
  let svc = SERVICES[0].id;
  layer.querySelectorAll('[data-svc]').forEach(b => b.addEventListener('click', () => {
    layer.querySelectorAll('[data-svc]').forEach(x => x.setAttribute('aria-pressed', 'false'));
    b.setAttribute('aria-pressed', 'true'); svc = b.dataset.svc;
  }));
  layer.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => openPanel(b.dataset.go)));
  $('#startNight').onclick = async () => {
    const c = current(), used = nightsUsed(p), title = $('#title').value.trim();
    if (onPlus(p) || used < CONFIG.FREE_MOVIE_NIGHTS || p.bonus_nights > 0) {
      const usedBonus = !onPlus(p) && used >= CONFIG.FREE_MOVIE_NIGHTS;
      if (usedBonus) p.bonus_nights -= 1;
      p.movie_nights[monthKey()] = used + 1;
      savePlace(p);
      await emit('movie_night_started', { ...ctxFor(p, c.as), props: { service: svc, title, movie_nights_month: used + 1, used_bonus_night: usedBonus, on_plus: onPlus(p) } });
      toast(`Movie night is on. Snacks ready, ${first(me(p).name)}?`);
      openPanel('watch');
    } else {
      await emit('limit_reached', { ...ctxFor(p, c.as), props: { feature: 'movie_night', limit: CONFIG.FREE_MOVIE_NIGHTS, used, service: svc, first_limit_ever: !p.hit_limit } });
      p.hit_limit = true; savePlace(p);
      $('#limit').innerHTML = `<div class="px-divider"></div><div class="offer px-inset"><div>
        <b>You two used all ${CONFIG.FREE_MOVIE_NIGHTS} movie nights this month.</b>
        <p class="small">Free nights come back on the 1st. If you'd like every night, Plus covers you both with one payment. Check your email too: there may be a little something from us.</p>
        <div class="btnrow"><button class="px-btn px-btn--small" data-go="plus">See Plus</button><button class="px-btn px-btn--paper px-btn--small" data-go="us">Have a code?</button></div></div></div>`;
      $('#limit').querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => openPanel(b.dataset.go)));
      renderHud();
    }
  };
}

function panelGames(p) {
  const plus = onPlus(p);
  const row = (g, kind) => `<div class="item px-inset"><span class="name">${esc(g.name)}</span>
      ${g.plus && !plus ? `<button class="px-btn px-btn--paper px-btn--small" data-locked="${g.id}" data-kind="${kind}">🔒 Plus</button>` : `<button class="px-btn px-btn--sage px-btn--small" data-play="${esc(g.name)}">Play</button>`}</div>`;
  return `<div class="card px-box px-shadow">
    ${head('Games for two', 'Games')}
    <div class="eyebrow">Two-player games</div>
    <div class="list" style="margin:.6em 0 1em">${GAMES.map(g => row(g, 'game')).join('')}</div>
    <div class="eyebrow">Escape rooms</div>
    <div class="list" style="margin-top:.6em">${ESCAPE_ROOMS.map(g => row(g, 'escape_room')).join('')}</div>
    <div id="limit"></div>
  </div>`;
}
function wireGames(p) {
  layer.querySelectorAll('[data-play]').forEach(b => b.addEventListener('click', () => toast(`${b.dataset.play}: ${p.partner ? 'waiting for ' + otherName(p) + ' to pick up the controller…' : 'this one needs two. Invite ' + otherName(p) + ' first.'}`)));
  layer.querySelectorAll('[data-locked]').forEach(b => b.addEventListener('click', async () => {
    const c = current();
    await emit('limit_reached', { ...ctxFor(p, c.as), props: { feature: b.dataset.kind, item: b.dataset.locked, first_limit_ever: !p.hit_limit } });
    p.hit_limit = true; savePlace(p);
    $('#limit').innerHTML = `<div class="px-divider"></div><div class="offer px-inset"><div><b>That room is part of Plus.</b>
      <p class="small">One of you pays, you both get it: all games and all 4 escape rooms.</p>
      <button class="px-btn px-btn--small" data-go="plus">See Plus</button></div></div>`;
    $('#limit').querySelector('[data-go]').onclick = () => openPanel('plus');
  }));
}

function priceFor(p) {
  const cc = me(p)?.country === 'IN' || p.builder?.country === 'IN' ? 'IN' : 'DEFAULT';
  const base = CONFIG.PRICES[cc];
  const hw = (p.codes || []).find(c => c.type === 'housewarming');
  if (!hw) return { ...base, hw: false };
  if (cc === 'IN') return { ...base, hw: true, yearlyHw: '899', monthlyHw: '99' };
  return { ...base, hw: true, yearlyHw: '22.49', monthlyHw: '2.65' };
}
function panelPlus(p) {
  const pr = priceFor(p), c = pr.currency;
  if (onPlus(p)) {
    return `<div class="card px-box px-shadow">${head('Soultied Plus', 'You two have Plus')}
      <p>${p.plus.plan === 'trial' ? `Your 2-week gift runs until <b>${esc(fmtLocal(p.plus.until, me(p).timezone, { weekday: 'long', month: 'short', day: 'numeric' }))}</b>.` : `Plan: <b>${esc(p.plus.plan)}</b>. Thank you for keeping the lights on.`}</p>
      <p class="small muted">Every movie night, all games, all 4 escape rooms. One payment covers you both.</p></div>`;
  }
  return `<div class="card px-box px-shadow">
    ${head('For the two of you', 'Soultied Plus')}
    <p><b>One of you pays, you both get it.</b> Movie nights with cameras every night, all games and all 4 escape rooms.</p>
    ${pr.hw ? `<p><span class="px-tag px-tag--sage">Housewarming price</span> Your code is applied.</p>` : ''}
    <div class="price">
      <button class="plan px-box" data-plan="yearly" aria-pressed="true">
        <div class="eyebrow">Yearly</div>
        <div class="amt">${c}${pr.hw ? pr.yearlyHw : pr.yearly}</div>
        <div class="small muted">${pr.hw ? `<s>${c}${pr.yearly}</s> for your first year` : `about ${c}${pr.perMonth} a month`}</div>
      </button>
      <button class="plan px-box" data-plan="monthly" aria-pressed="false">
        <div class="eyebrow">Monthly</div>
        <div class="amt">${c}${pr.hw ? pr.monthlyHw : pr.monthly}</div>
        <div class="small muted">${pr.hw ? `<s>${c}${pr.monthly}</s> for your first month` : 'a month'}</div>
      </button>
    </div>
    <p class="small muted">Full refund within 7 days if it's not for you.${me(p)?.country === 'IN' ? ' Plans in India don’t renew on their own; we send one reminder before yours ends.' : ''}</p>
    <div class="btnrow"><button class="px-btn px-btn--sage" id="buy">Start Plus (demo, no payment)</button></div>
  </div>`;
}
function wirePlus(p) {
  let plan = 'yearly';
  layer.querySelectorAll('[data-plan]').forEach(b => b.addEventListener('click', () => {
    layer.querySelectorAll('[data-plan]').forEach(x => x.setAttribute('aria-pressed', 'false'));
    b.setAttribute('aria-pressed', 'true'); plan = b.dataset.plan;
  }));
  const buy = $('#buy');
  if (buy) buy.onclick = async () => {
    const pr = priceFor(p), c = current();
    const price = plan === 'yearly' ? (pr.hw ? pr.yearlyHw : pr.yearly) : (pr.hw ? pr.monthlyHw : pr.monthly);
    const code = (p.codes || []).find(x => x.type === 'housewarming')?.code || '';
    p.plus = { plan, started_at: isoNow(), price, currency: pr.currency, code };
    savePlace(p);
    await emit('plus_started', { ...ctxFor(p, c.as), props: { plan, price, currency: pr.currency, code, housewarming: pr.hw, payer_user_id: me(p).user_id } });
    toast('Plus is on for both of you.');
    openPanel('plus'); renderMenu();
  };
}

// codes from the n8n vault: BN-… bonus night, PT-… 2-week Plus trial, HW-… housewarming price
function redeem(p, raw) {
  const code = raw.trim().toUpperCase();
  if (!code) return 'Type the code from your email.';
  if ((p.codes || []).some(c => c.code === code)) return 'That code is already on your place.';
  let type;
  if (code.startsWith('BN-')) { type = 'bonus_night'; p.bonus_nights = (p.bonus_nights || 0) + 1; }
  else if (code.startsWith('PT-')) { type = 'plus_trial'; p.plus = { plan: 'trial', started_at: isoNow(), until: new Date(Date.now() + 14 * 864e5).toISOString(), code }; }
  else if (code.startsWith('HW-')) { type = 'housewarming'; }
  else return 'Hmm, that code doesn’t look right. Codes start with BN-, PT- or HW-.';
  p.codes = [...(p.codes || []), { code, type, at: isoNow() }];
  savePlace(p);
  return { bonus_night: 'One bonus movie night, on us. Enjoy tonight.', plus_trial: 'Plus is on for 2 weeks, for both of you.', housewarming: 'Your housewarming price is ready in Plus.' }[type];
}

function panelUs(p) {
  const c = current(), m = me(p);
  const days = Math.max(0, Math.floor((Date.now() - Date.parse(p.created_at)) / 864e5));
  return `<div class="card px-box px-shadow">
    ${head('Our little place', 'Us')}
    <div class="item px-inset"><span class="name">${esc(first(p.builder.name))} &amp; ${esc(p.partner ? first(p.partner.name) : first(p.partner_name) + ' (seat saved)')}</span><span class="small muted">Moved in ${days === 0 ? 'today' : days + ' days ago'}</span></div>
    <div class="px-divider"></div>
    <dl class="kv">
      <dt>You</dt><dd>${esc(m.name)} · ${esc(m.timezone || 'no time zone')}</dd>
      ${p.partner ? `<dt>${esc(otherName(p))}</dt><dd>${esc(other(p).timezone || 'no time zone')}</dd>` : ''}
      <dt>Status</dt><dd>${esc(status(p))}</dd>
      <dt>Plus</dt><dd>${onPlus(p) ? esc(p.plus.plan) : 'free plan'}</dd>
    </dl>
    <div class="px-divider"></div>
    ${telegramBox(p, c.as)}
    <div class="eyebrow">What we may send you</div>
    <div class="stack" style="margin-top:.6em">
      <label class="px-check"><input type="checkbox" id="cEmail" ${m.consent?.email ? 'checked' : ''}> Email about our place (at most one a day)</label>
      <label class="px-check"><input type="checkbox" id="cPush" ${m.consent?.push ? 'checked' : ''}> Reminders on this device</label>
    </div>
    <div class="px-divider"></div>
    <div class="eyebrow">Have a code?</div>
    <div class="linkbox"><input class="px-input" id="code" placeholder="BN-… / PT-… / HW-…"><button class="px-btn px-btn--small px-btn--sage" id="redeem">Use it</button></div>
    <p class="small muted" id="codeMsg"></p>
    ${settings().deleteUrl ? `<div class="px-divider"></div>
    <div class="eyebrow">Your data</div>
    <p class="small muted">Deletes this place, both seats and every message record we keep for it.</p>
    <button class="px-btn px-btn--paper px-btn--small" id="del">Delete our data</button>` : ''}
  </div>`;
}
function wireUs(p) {
  const c = current();
  const upd = () => { p[c.as].consent = { email: $('#cEmail').checked, push: $('#cPush').checked }; savePlace(p); toast('Saved. We only send what you said yes to.'); };
  $('#cEmail').onchange = upd; $('#cPush').onchange = upd;
  $('#redeem').onclick = () => { const r = redeem(p, $('#code').value); $('#codeMsg').textContent = r; if (!/look right|already|Type/.test(r)) { $('#code').value = ''; renderMenu(); } };
  const del = $('#del');
  if (del) del.onclick = async () => {
    if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = 'Tap again to delete for good'; del.classList.remove('px-btn--paper'); return; }
    const s = settings();
    await send({ request: 'delete_my_data', at: isoNow(), place_id: p.place_id, user_id: me(p).user_id }, { url: s.deleteUrl, kind: 'delete' });
    const all = places(); delete all[p.place_id]; store.set(PLACES, all); setCurrent(null);
    closePanel(); boot(); toast('Your place and its data are gone.');
  };
}

const PANELS = {
  invite: [panelInvite, wireInvite],
  letters: [panelLetters, wireLetters],
  watch: [panelWatch, wireWatch],
  games: [panelGames, wireGames],
  plus: [panelPlus, wirePlus],
  us: [panelUs, wireUs],
};
function openPanel(name) {
  const p = getPlace(current()?.place_id);
  if (!p) return;
  if (name === 'room') return closePanel();
  if (name === 'invite' && p.partner) name = 'us';
  const [render, wire] = PANELS[name];
  show(render(p));
  wire(p);
  renderHud(); renderMenu(); syncRoom();
}

// ---------------------------------------------------------------------------
// menu + hud
// ---------------------------------------------------------------------------
function renderMenu() {
  const p = getPlace(current()?.place_id);
  const zone = $('#menuZone');
  if (!p) { zone.hidden = true; return; }
  zone.hidden = false;
  const c = current();
  const L = p.letters?.[todayKey(p.builder.timezone)] || {};
  const o = other(p);
  $('#menu').innerHTML = `
    <div class="brand">Soultied<small>· Our Little Place</small></div>
    <div class="row tabs">
      ${[['room', 'Room'], ['letters', 'Letters', !L[c.as]], ['watch', 'Watch together'], ['games', 'Games'], ['plus', onPlus(p) ? 'Plus ✦' : 'Plus'], ['us', 'Us']]
        .map(([id, label, badge]) => `<button class="px-btn px-btn--paper px-btn--small" data-open="${id}">${label}${badge ? ' <span class="badge"></span>' : ''}</button>`).join('')}
    </div>
    <div class="row">
      <span class="status"><span class="dot ${o ? 'on' : ''}"></span>${o ? `${esc(first(o.name))} is ${L[c.as === 'builder' ? 'partner' : 'builder'] ? 'home today' : 'resting'}` : `${esc(first(p.partner_name))}'s seat is saved`}</span>
      ${!p.partner ? `<button class="px-btn px-btn--sage px-btn--small" data-open="invite">Invite ${esc(first(p.partner_name))}</button>` : ''}
      ${p.partner && !p.partner.remote && !p.builder.remote ? `<button class="px-btn px-btn--small" id="swap" title="Demo only: switch to the other seat">Playing as ${esc(first(me(p).name))} ⇄</button>` : `<span class="px-btn px-btn--small" style="cursor:default">${esc(first(me(p).name))}</span>`}
    </div>`;
  $('#menu').querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => { openPanel(b.dataset.open); zone.classList.remove('open'); }));
  const swap = $('#swap');
  if (swap) swap.onclick = () => { setCurrent({ place_id: p.place_id, as: c.as === 'builder' ? 'partner' : 'builder' }); boot(); toast(`Now playing as ${first(me(getPlace(p.place_id)).name)}.`); };
}

function renderHud() {
  const p = getPlace(current()?.place_id);
  const hud = $('#hud');
  if (!p) { hud.hidden = true; return; }
  hud.hidden = false;
  const c = current();
  const L = p.letters?.[todayKey(p.builder.timezone)] || {};
  hud.innerHTML = `
    <div class="line">${L[c.as] ? 'Today’s letter is answered ✓' : 'Today’s letter ✉'}</div>
    <div class="line">${fireLit(p) ? 'The fire’s lit · you both showed up today' : 'Embers · both show up today to light it again'}</div>
    ${p.partner ? `<div class="line">${esc(first(other(p).name))} · on the couch with you</div>` : `<div class="line">${esc(first(p.partner_name))} · seat saved${p.invite_shared_at ? ', invite sent' : ''}</div>`}
    <div class="line">Watch together · ${onPlus(p) ? 'every night' : `${Math.max(0, CONFIG.FREE_MOVIE_NIGHTS - nightsUsed(p)) + (p.bonus_nights || 0)} nights left this month`}</div>
    <div class="hint">▲ Move to the top edge for the menu</div>`;
}

function renderRoomChrome() { syncRoom(); renderMenu(); renderHud(); }

// ---------------------------------------------------------------------------
// cross-device sync: each browser keeps its own copy of the room, so it asks n8n (W17 Place sync)
// whether the other person has joined, answered today's letter, or started Plus
// ---------------------------------------------------------------------------
const SYNC_EVERY = 20e3, SYNC_FOR = 30 * 60e3;
const syncStarted = Date.now();
let syncBusy = false;
function syncUrl(placeId) {
  const s = settings();
  const base = s.webhookUrl.replace(/\/soultied\/events\/?$/, '/soultied/place');
  return base === s.webhookUrl ? '' : `${base}?place_id=${encodeURIComponent(placeId)}`;
}
function needsSync(p) {
  if (!p) return false;
  if (!p.partner || p.builder?.user_id === 'u_builder') return true;
  const c = current(); const otherRole = c?.as === 'builder' ? 'partner' : 'builder';
  return !(p.letters?.[todayKey(p.builder.timezone)] || {})[otherRole];
}
async function syncPlace(force = false) {
  const c = current(); const p = c && getPlace(c.place_id);
  if (!p || syncBusy || (!force && !needsSync(p))) return;
  const url = syncUrl(p.place_id); if (!url) return;
  syncBusy = true;
  try {
    const s = settings();
    const r = await fetch(url, { headers: { [s.secretHeader]: s.secret } }).then(x => x.json());
    if (!r?.found) return;
    const fresh = getPlace(p.place_id); if (!fresh) return;
    let changed = false, joinedNow = false;
    const asPerson = (o, role) => ({ user_id: o.user_id, role, name: o.name, country: o.country, timezone: o.timezone, consent: { email: false, push: false }, remote: true });
    if (r.partner && !fresh.partner && c.as === 'builder') { fresh.partner = asPerson(r.partner, 'partner'); fresh.partner_joined_at = r.partner_joined_at; changed = joinedNow = true; }
    if (r.builder && c.as === 'partner' && (fresh.builder?.user_id === 'u_builder' || !fresh.builder?.timezone)) { fresh.builder = asPerson(r.builder, 'builder'); changed = true; }
    if (r.invite_shared_at && !fresh.invite_shared_at) { fresh.invite_shared_at = r.invite_shared_at; changed = true; }
    const otherRole = c.as === 'builder' ? 'partner' : 'builder';
    const o = r[otherRole];
    const day = todayKey(fresh.builder.timezone);
    if (o?.letter_answer && o.letter_date === day && !(fresh.letters?.[day] || {})[otherRole]) {
      fresh.letters = fresh.letters || {}; fresh.letters[day] = { ...(fresh.letters[day] || {}), [otherRole]: o.letter_answer }; changed = true;
      if (fireLit(fresh)) toast(`${first(o.name)} opened today's letter too. The fire is lit.`);
    }
    if (r.plus_status === 'plus' && fresh.plus?.plan !== 'yearly' && fresh.plus?.plan !== 'monthly') { fresh.plus = { plan: 'yearly', started_at: '', synced: true }; changed = true; }
    if (r.plus_status === 'trial' && r.trial_until && !fresh.plus) { fresh.plus = { plan: 'trial', until: r.trial_until, synced: true }; changed = true; }
    if (!changed) return;
    savePlace(fresh);
    renderRoomChrome();
    if (joinedNow) {
      const open = layer.querySelector('h2')?.textContent || '';
      if (/^Save a seat/.test(open)) closePanel();
      toast(`${first(fresh.partner.name)} just walked in. You're both home.`);
    }
  } catch { /* offline or n8n asleep: try again next time */ } finally { syncBusy = false; }
}
setInterval(() => { if (Date.now() - syncStarted < SYNC_FOR && !document.hidden) syncPlace(); }, SYNC_EVERY);
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncPlace(); });

// touch devices have no hover: tap the top edge to open the menu
$('#menuZone').addEventListener('click', e => { if (e.target.id === 'menuZone') e.currentTarget.classList.toggle('open'); });

// another tab (the partner) changed the place: refresh
window.addEventListener('storage', e => {
  if (e.key === PLACES && !document.body.classList.contains('join') && current()) {
    renderRoomChrome();
    const open = layer.querySelector('h2')?.textContent || '';
    if (/^Save a seat/.test(open) && getPlace(current().place_id)?.partner) { closePanel(); toast(`${otherName(getPlace(current().place_id))} just walked in. You're both home.`); }
  }
});

// ---------------------------------------------------------------------------
// demo drawer: settings, manual events, duplicates, mock data, log
// ---------------------------------------------------------------------------
const demo = $('#demo');
$('#demoBtn').onclick = () => { demo.hidden = !demo.hidden; if (!demo.hidden) renderDemo(); };

function renderDemo() {
  const s = settings();
  const p = getPlace(current()?.place_id);
  demo.innerHTML = `
    <div class="card-head"><h3>Demo drawer</h3><button class="px-btn px-btn--paper px-btn--small" id="demoClose">✕</button></div>
    <label class="field"><span class="px-label">n8n event webhook (W0)</span><input class="px-input" id="sUrl" value="${esc(s.webhookUrl)}"></label>
    <label class="field"><span class="px-label">Delete-my-data webhook</span><input class="px-input" id="sDel" value="${esc(s.deleteUrl)}"></label>
    <div class="grid2">
      <label class="field"><span class="px-label">Secret header</span><input class="px-input" id="sHead" value="${esc(s.secretHeader)}"></label>
      <label class="field"><span class="px-label">Secret value</span><input class="px-input" id="sSec" value="${esc(s.secret)}"></label>
    </div>
    <label class="px-check"><input type="checkbox" id="sOn" ${s.sendEnabled ? 'checked' : ''}> Send events to n8n (off = log only)</label>
    <div class="row"><button class="px-btn px-btn--sage px-btn--small" id="sSave">Save settings</button></div>
    <div class="px-divider"></div>
    <h3>Fire an event</h3>
    ${p ? `<p class="small muted">Place <b>${esc(p.place_id)}</b> · ${esc(status(p))}</p>
    <div class="row">
      <select class="px-input" id="evName" style="flex:1">${EVENTS.map(e => `<option>${e}</option>`).join('')}</select>
      <select class="px-input" id="evAs" style="width:auto"><option value="builder">as builder</option>${p.partner ? '<option value="partner">as partner</option>' : ''}</select>
      <button class="px-btn px-btn--small" id="evFire">Fire</button>
    </div>
    <div class="row">
      <button class="px-btn px-btn--paper px-btn--small" id="evQuiet" title="Normally W8 decides this">Mark gone quiet</button>
      <button class="px-btn px-btn--paper px-btn--small" id="evDup" title="Same place, event and time: W0 should ignore it">Resend last (duplicate)</button>
      <button class="px-btn px-btn--paper px-btn--small" id="evBad" title="Unknown event name: W0 should answer 400">Send bad payload</button>
    </div>` : `<p class="small muted">Build a place first, or send mock couples below.</p>`}
    <div class="px-divider"></div>
    <h3>Mock couples (W16)</h3>
    <p class="small muted">Sends couples in the starter-pack shape with mixed countries, sources and consent, plus the five failure cases: no consent, missing time zone, duplicate event, partner joins mid-nudge, bad payload.</p>
    <div class="row">
      <label class="small">Couples <input class="px-input" id="mN" type="number" min="1" max="40" value="10" style="width:5em"></label>
      <label class="small">Gap (ms) <input class="px-input" id="mGap" type="number" min="0" value="1200" style="width:6em"></label>
      <button class="px-btn px-btn--small" id="mGo">Send mock couples</button>
    </div>
    <p class="small muted" id="mProg"></p>
    <div class="px-divider"></div>
    <h3>Watch-party bridge (W18)</h3>
    <p class="small muted">Pretends the extension just finished a watch party for two people with no shared place yet. One has an account and email consent; the other is anonymous, so only the in-extension card would reach them.</p>
    <div class="row">
      <label class="small">Minutes <input class="px-input" id="wpMin" type="number" min="1" value="112" style="width:5em"></label>
      <label class="small">People <input class="px-input" id="wpPeople" type="number" min="1" max="6" value="2" style="width:4em"></label>
      <label class="small">Email <input class="px-input" id="wpEmail" value="priya.mock@example.com" style="width:12em"></label>
      <button class="px-btn px-btn--small" id="wpGo">Send watch_party_ended</button>
    </div>
    <p class="small muted" id="wpOut"></p>
    <div class="px-divider"></div>
    <div class="card-head"><h3>Event log</h3><span class="row"><button class="px-btn px-btn--paper px-btn--small" id="logClear">Clear</button><button class="px-btn px-btn--paper px-btn--small" id="reset">Reset room</button></span></div>
    <div class="log" id="log"></div>`;
  $('#demoClose').onclick = () => { demo.hidden = true; };
  $('#sSave').onclick = () => {
    saveSettings({ webhookUrl: $('#sUrl').value.trim(), deleteUrl: $('#sDel').value.trim(), secretHeader: $('#sHead').value.trim() || 'X-Soultied-Secret', secret: $('#sSec').value, sendEnabled: $('#sOn').checked });
    toast('Settings saved in this browser.');
  };
  if (p) {
    $('#evFire').onclick = async () => {
      const role = $('#evAs').value, ev = $('#evName').value;
      await emit(ev, { ...ctxFor(getPlace(p.place_id), role), props: { manual: true } });
    };
    $('#evQuiet').onclick = async () => {
      const fresh = getPlace(p.place_id); fresh.quiet = true; savePlace(fresh);
      await emit('went_quiet', { ...ctxFor(fresh, 'builder'), props: { last_shared_moment: lastMoment(fresh), manual: true } });
      renderHud();
    };
    $('#evDup').onclick = async () => {
      const l = lastSent();
      if (!l) return toast('Nothing sent yet.');
      await send(l.payload);
    };
    $('#evBad').onclick = async () => {
      const fresh = getPlace(p.place_id);
      const bad = buildPayload('partner_jumped', ctxFor(fresh, 'builder'));
      delete bad.at;
      await send(bad);
    };
  }
  $('#mGo').onclick = async () => {
    const n = Math.min(40, Math.max(1, +$('#mN').value || 10)), gap = Math.max(0, +$('#mGap').value || 0);
    $('#mGo').disabled = true;
    await runMock(n, gap, (done, total, note) => { const el = $('#mProg'); if (el) el.textContent = `${done} / ${total} events sent${note ? ' · ' + note : ''}`; });
    const b = $('#mGo'); if (b) b.disabled = false;
  };
  $('#wpGo').onclick = async () => {
    const s = settings();
    const url = s.webhookUrl.replace(/\/soultied\/events\/?$/, '/soultied/watch-party');
    const n = Math.max(1, Math.min(6, +$('#wpPeople').value || 2));
    const tz = guessTz(), cc = guessCountry(tz);
    const people = Array.from({ length: n }, (_, i) => i === 0
      ? { user_id: uid('u_ext'), has_account: true, name: 'Priya', email: $('#wpEmail').value.trim(), consent_email: true, timezone: tz, country: cc }
      : { anon_id: uid('anon'), has_account: false });
    const payload = { event: 'watch_party_ended', party_id: uid('wp'), ended_at: isoNow(), duration_min: +$('#wpMin').value || 0, has_shared_place: false, participants: people };
    $('#wpOut').textContent = 'Sending…';
    const e = await send(payload, { url, kind: 'watch_party' });
    let r = {}; try { r = JSON.parse(e.response || '{}'); } catch { /* not json */ }
    $('#wpOut').textContent = e.status === 200
      ? (r.eligible ? `Eligible: the in-extension card shows to both, and ${r.email_candidates} signed-up person gets the email (through Deliver).` : `Skipped: ${(r.reasons || []).join('; ')}`)
      : `Failed (${e.status}). Is W18 published?`;
  };
  $('#logClear').onclick = () => clearLog();
  $('#reset').onclick = () => {
    if ($('#reset').dataset.armed !== '1') { $('#reset').dataset.armed = '1'; $('#reset').textContent = 'Tap again to reset'; return; }
    store.del(PLACES); store.del(CURRENT); store.del(TOUCH); location.href = location.pathname;
  };
  onLogRender();
}

function lastMoment(p) {
  const days = Object.keys(p.letters || {}).sort();
  if (days.length) return `letter on ${days[days.length - 1]}`;
  if (nightsUsed(p)) return 'a movie night';
  return 'moving in';
}

let unsub;
function onLogRender() {
  if (unsub) unsub();
  unsub = onLog(entries => {
    const el = $('#log');
    if (!el) return;
    el.innerHTML = entries.length ? entries.slice(0, 60).map(e => {
      const ok = typeof e.status === 'number' && e.status < 300;
      const ev = e.payload?.event || e.payload?.request || '?';
      return `<details><summary><span class="st ${ok ? 'ok' : (e.status === 'not sent' ? '' : 'bad')}">${esc(e.status)}</span><b>${esc(ev)}</b><span class="muted small">${esc(e.payload?.props?.name || '')} · ${esc(new Date(e.at).toLocaleTimeString())}</span></summary>
        ${e.note ? `<p class="small muted">${esc(e.note)}</p>` : ''}
        <pre>${esc(JSON.stringify(e.payload, null, 2))}</pre>
        ${e.response ? `<p class="small"><b>Response</b></p><pre>${esc(e.response)}</pre>` : ''}</details>`;
    }).join('') : '<p class="small muted">No events yet.</p>';
  });
}

// ---------------------------------------------------------------------------
// email preferences (?prefs=fewer|stop|all&place=…&who=…): one click, no login, applied straight away
// ---------------------------------------------------------------------------
const PREFS = {
  all: ['Every note is back on', 'You will get letters, plans, gentle nudges and offers. Still at most one message a day.'],
  fewer: ['Fewer messages, done', 'From now on you only get the essentials: your invite, your welcome and gifts you unlocked. No nudges, no offers.'],
  stop: ['You will not hear from us', 'Nothing more by email. Your room stays exactly as it is, and you can come back any time.'],
};
async function renderPrefs() {
  const level = PREFS[params.get('prefs')] ? params.get('prefs') : 'fewer';
  const placeId = params.get('place') || '';
  const who = params.get('who') === 'partner' ? 'partner' : 'builder';
  const [title, body] = PREFS[level];
  show(`<div class="card px-box px-shadow">
    <div class="eyebrow">Your messages</div><h1>${esc(title)}</h1><p>${esc(body)}</p>
    <p class="small muted" id="prefsState">Saving…</p>
    <div class="px-divider"></div>
    <div class="btnrow">
      ${level !== 'all' ? '<button class="px-btn px-btn--paper px-btn--small" data-level="all">Keep everything</button>' : ''}
      ${level !== 'fewer' ? '<button class="px-btn px-btn--paper px-btn--small" data-level="fewer">Only the essentials</button>' : ''}
      ${level !== 'stop' ? '<button class="px-btn px-btn--paper px-btn--small" data-level="stop">Stop all</button>' : ''}
      <a class="px-btn px-btn--sage px-btn--small" href="${esc(location.pathname)}">Go to our room</a>
    </div></div>`, { dim: true });
  layer.querySelectorAll('[data-level]').forEach(b => b.addEventListener('click', () => {
    history.replaceState(null, '', `${location.pathname}?prefs=${b.dataset.level}&place=${encodeURIComponent(placeId)}&who=${who}`);
    params.set('prefs', b.dataset.level); renderPrefs();
  }));
  if (!placeId) { $('#prefsState').textContent = 'This link is missing its room, so nothing changed. Use the link from your latest email.'; return; }
  const local = getPlace(placeId);
  if (local?.[who]) { local[who].msg_level = level; local[who].consent = { ...(local[who].consent || {}), email: level !== 'stop' }; savePlace(local); }
  const res = await emit('prefs_changed', {
    place: { place_id: placeId, source: 'email', channel: 'email' },
    user: { user_id: `prefs_${who}`, role: who, name: '', email: '', country: '', timezone: '', consent: { email: level !== 'stop', push: false } },
    props: { level },
  });
  const el = $('#prefsState');
  if (el) el.textContent = res.status === 200 ? 'Saved. This applies to every message from now on.' : 'We could not save that just now. Please try the link again in a minute.';
}

// ---------------------------------------------------------------------------
// boot
// ---------------------------------------------------------------------------
function boot() {
  closePanel();
  if (params.get('prefs')) { $('#menuZone').hidden = true; $('#hud').hidden = true; syncRoom(); return renderPrefs(); }
  if (params.get('join') && !(current()?.as === 'partner' && current()?.place_id === params.get('join') && getPlace(params.get('join'))?.partner)) {
    $('#menuZone').hidden = true; $('#hud').hidden = true;
    return renderJoin();
  }
  const c = current();
  const p = c && getPlace(c.place_id);
  if (!p || !p[c.as]) {
    setCurrent(null);
    syncRoom(); renderMenu(); renderHud();
    return renderOnboarding();
  }
  renderRoomChrome();
  syncPlace(true);
}
boot();
