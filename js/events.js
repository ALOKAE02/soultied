// Event client: builds payloads in the case starter-pack shape and POSTs them to n8n.
import { CONFIG, EVENTS } from './config.js?v=5';

const SETTINGS_KEY = 'soultied.settings';
const LOG_KEY = 'soultied.eventlog';

function safeGet(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
}
function safeSet(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* private mode: fine */ }
}

export function settings() {
  return {
    webhookUrl: CONFIG.WEBHOOK_URL,
    deleteUrl: CONFIG.DELETE_WEBHOOK_URL,
    secretHeader: CONFIG.SECRET_HEADER,
    secret: CONFIG.SECRET,
    sendEnabled: true,
    ...safeGet(SETTINGS_KEY, {}),
  };
}
export function saveSettings(s) { safeSet(SETTINGS_KEY, s); }

let log = safeGet(LOG_KEY, []);
const listeners = new Set();
export function onLog(fn) { listeners.add(fn); fn(log); return () => listeners.delete(fn); }
function pushLog(entry) {
  log = [entry, ...log].slice(0, 200);
  safeSet(LOG_KEY, log);
  listeners.forEach(fn => fn(log));
}
export function clearLog() { log = []; safeSet(LOG_KEY, log); listeners.forEach(fn => fn(log)); }
export function lastSent() { return log.find(l => l.payload && l.kind === 'event'); }

export function isoNow() { return new Date().toISOString(); }

export function deviceType() {
  try { return window.matchMedia('(pointer: coarse)').matches ? 'phone' : 'laptop'; } catch { return 'laptop'; }
}

// Build the starter-pack payload: event, at, place_id, user_id, country, timezone, source, channel, consent.
// Anything extra the workflows need (names, email, feature hit, answer) rides along in `props`.
export function buildPayload(event, { place, user, props = {}, at }) {
  return {
    event,
    at: at || isoNow(),
    place_id: place.place_id,
    user_id: user.user_id,
    country: user.country || '',
    timezone: user.timezone || '',
    source: place.source || 'direct',
    channel: place.channel || 'web',
    consent: { email: !!user.consent?.email, push: !!user.consent?.push },
    props: {
      role: user.role,
      name: user.name,
      email: user.email,
      phone: user.phone || '',
      telegram_ok: !!user.telegram,
      device: user.device || deviceType(),
      ...props,
    },
  };
}

export async function send(payload, { url, kind = 'event' } = {}) {
  const s = settings();
  const target = url || s.webhookUrl;
  const entry = { id: Math.random().toString(36).slice(2), kind, at: isoNow(), payload, target, status: 'sending' };
  if (!EVENTS.includes(payload.event) && kind === 'event') entry.note = 'not one of the 9 known events (W0 should answer 400)';
  if (!s.sendEnabled || !target) {
    entry.status = 'not sent';
    entry.note = 'Sending is switched off in the Demo drawer';
    pushLog(entry);
    return entry;
  }
  try {
    const res = await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [s.secretHeader]: s.secret },
      body: JSON.stringify(payload),
    });
    entry.status = res.status;
    const text = await res.text();
    entry.response = text.slice(0, 600);
  } catch (err) {
    entry.status = 'failed';
    entry.response = String(err.message || err) + ' (is n8n running, is the workflow active, and is CORS allowed for this origin?)';
  }
  pushLog(entry);
  return entry;
}

export function emit(event, ctx) {
  return send(buildPayload(event, ctx));
}
