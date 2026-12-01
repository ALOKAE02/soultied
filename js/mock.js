// W16 mock generator: couples in the starter-pack shape, including the five failure cases.
// All names are made up and every email is @example.com, so nothing reaches a real person.
import { buildPayload, send } from './events.js?v=4';

const PAIRS = [
  ['Aanya', 'IN', 'Asia/Kolkata', 'Rohan', 'CA', 'America/Toronto'],
  ['Meera', 'IN', 'Asia/Kolkata', 'Kabir', 'GB', 'Europe/London'],
  ['Zoe', 'US', 'America/New_York', 'Liam', 'DE', 'Europe/Berlin'],
  ['Ishaan', 'IN', 'Asia/Kolkata', 'Tara', 'AU', 'Australia/Sydney'],
  ['Priya', 'AE', 'Asia/Dubai', 'Arjun', 'IN', 'Asia/Kolkata'],
  ['Sam', 'GB', 'Europe/London', 'Noor', 'SG', 'Asia/Singapore'],
  ['Diya', 'IN', 'Asia/Kolkata', 'Vikram', 'US', 'America/New_York'],
  ['Maya', 'CA', 'America/Toronto', 'Leo', 'IE', 'Europe/Dublin'],
  ['Anika', 'IN', 'Asia/Kolkata', 'Dev', 'NL', 'Europe/Amsterdam'],
  ['Ella', 'AU', 'Australia/Sydney', 'Max', 'NZ', 'Pacific/Auckland'],
  ['Riya', 'IN', 'Asia/Kolkata', 'Aarav', 'FR', 'Europe/Paris'],
  ['Nora', 'US', 'America/New_York', 'Kai', 'IN', 'Asia/Kolkata'],
];

// source mix from the deck (share of sign-ups)
const SOURCES = [['search', 28], ['instagram', 21], ['direct', 20], ['reddit', 17], ['producthunt', 14]];
function pickSource(r) {
  let x = r * 100;
  for (const [s, w] of SOURCES) { if ((x -= w) < 0) return s; }
  return 'direct';
}

const CASES = ['happy', 'no_consent', 'missing_tz', 'duplicate', 'joins_mid_nudge', 'bad_payload'];

const rnd = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const H = 3600e3;

export async function runMock(n, gap, progress) {
  const now = Date.now();
  const queue = [];
  for (let i = 0; i < n; i++) {
    const [bn, bc, btz, pn, pc, ptz] = PAIRS[i % PAIRS.length];
    const suffix = i >= PAIRS.length ? String(Math.floor(i / PAIRS.length) + 1) : '';
    const kase = CASES[i] || 'normal';
    const placeId = `pl_mock_${String(i + 1).padStart(3, '0')}_${now.toString(36).slice(-4)}`;
    const source = i === 0 ? 'direct' : pickSource(rnd());
    const consent = kase === 'no_consent' ? { email: false, push: false }
      : kase === 'happy' ? { email: true, push: true }
      : { email: rnd() > 0.12, push: rnd() > 0.6 };
    const device = rnd() > 0.45 ? 'laptop' : 'phone';
    const builder = { user_id: `u_mock_b${i + 1}`, role: 'builder', name: bn + suffix, email: `${(bn + suffix).toLowerCase()}@example.com`, country: bc, timezone: kase === 'missing_tz' ? '' : btz, consent, device };
    const partner = { user_id: `u_mock_p${i + 1}`, role: 'partner', name: pn + suffix, email: `${(pn + suffix).toLowerCase()}@example.com`, country: pc, timezone: ptz, consent: { email: true, push: false }, device: 'phone' };
    const place = { place_id: placeId, source, channel: 'web' };

    // the invite went out between 30 min and 80 h ago
    const tInvite = kase === 'joins_mid_nudge' ? now - 7 * H : now - (0.5 + rnd() * 79.5) * H;
    const tCreated = tInvite - (5 + rnd() * 115) * 60e3;
    const tSigned = tCreated - 3 * 60e3;
    const iso = t => new Date(t).toISOString();
    const base = { mock: true, mock_case: kase };

    const ev = (event, user, at, props = {}) => buildPayload(event, { place, user, at: iso(at), props: { ...base, ...props } });

    queue.push(ev('signed_up', builder, tSigned));
    const created = ev('place_created', builder, tCreated, { partner_name: partner.name, line: i === 0 ? 'I miss our Sunday chai.' : '' });
    queue.push(created);
    if (kase === 'duplicate') queue.push(JSON.parse(JSON.stringify(created))); // exact same place + event + at
    queue.push(ev('invite_shared', builder, tInvite, { how: 'whatsapp', partner_name: partner.name }));

    // who joins: about 45% of couples, plus the mid-nudge case (joins at +6.5h, after the first nudge)
    let joinAt = null;
    if (kase === 'joins_mid_nudge') joinAt = tInvite + 6.5 * H;
    else if (kase !== 'no_consent' && kase !== 'happy' && rnd() < 0.45) joinAt = tInvite + (0.3 + rnd() * 60) * H;
    if (joinAt && joinAt < now) {
      queue.push(ev('partner_joined', partner, joinAt, { builder_user_id: builder.user_id, builder_name: builder.name, hours_since_invite: +((joinAt - tInvite) / H).toFixed(2) }));
      queue.push(ev('letter_opened', partner, joinAt + 2 * 60e3, { question: 'Surprises for you?', answer: 'Love them' }));
      if (rnd() > 0.3) queue.push(ev('letter_opened', builder, joinAt + 40 * 60e3, { question: 'Surprises for you?', answer: 'Like a hint' }));
      if (rnd() < 0.25) queue.push(ev('limit_reached', builder, Math.min(now - 60e3, joinAt + 20 * H), { feature: 'movie_night', limit: 3, used: 3, first_limit_ever: true }));
    }
    if (kase === 'bad_payload') {
      const bad = ev('partner_jumped', builder, now);
      delete bad.at;
      queue.push(bad);
    }
  }
  // send in time order so W0 sees a believable stream
  queue.sort((a, b) => (Date.parse(a.at || 0) || now) - (Date.parse(b.at || 0) || now));
  let done = 0;
  for (const payload of queue) {
    await send(payload);
    done++;
    progress(done, queue.length, payload.props?.mock_case !== 'normal' ? payload.props.mock_case : '');
    if (gap) await sleep(gap);
  }
  progress(done, queue.length, 'done');
}
