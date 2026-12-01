# Soultied · a little place for two (case build)

**Live:** https://alokae02.github.io/soultied/

A working copy of the Soultied room, built so the n8n marketing machine has real events to react to.
The pixel room (window with snow, fireplace, couch, Biscuit the cat) is drawn on a 320×180 canvas and lit with a
dithered lamplight pass. It uses the live site's palette and Pixelify Sans.

Only the parts the automation needs are built. Everything a couple does fires one event to n8n:

| In the room | Event | n8n workflow |
|---|---|---|
| Sign up ("Build our place") | `signed_up`, `place_created` | W0 → W4 invite composer |
| Copy / WhatsApp the invite | `invite_shared` | W5 seat clock (6/24/48/72 h) |
| Partner opens the link and takes the seat | `partner_joined` | W6 welcome + gift, W7 first-week plan |
| Answer today's letter (both answered → the fire lights) | `letter_opened` | W6b 2-week Plus switch-on |
| Start a movie night (3 free a month) | `movie_night_started` | counters |
| 4th movie night / a locked escape room or game | `limit_reached` | W9 bonus night + housewarming price |
| Start Plus (demo, no payment) | `plus_started` | scoreboard |
| Demo drawer → Mark gone quiet | `went_quiet` | W12 win-back |
| Us → Delete our data | POST to `/soultied/delete` | delete-my-data |

Codes the machine emails (`BN-` bonus night, `PT-` 2 weeks of Plus, `HW-` housewarming price) can be pasted into **Us → Have a code?**.

## Run it

```powershell
python -m http.server 5173
```

Open http://localhost:5173. To try both seats on one computer, use the invite panel's "Open Rohan's page in a new tab".
Each tab remembers who it is.

No n8n yet? Start the stand-in receiver. It checks the secret, validates, dedupes and prints events:

```powershell
python -u tools/mock_webhook.py 5678
```

Stop it before starting n8n, since both use port 5678.

## The Demo drawer (⚙ bottom right)

- Webhook URL, delete URL and shared secret header, saved in this browser.
- Fire any of the 9 events by hand, as the builder or the partner.
- **Resend last (duplicate)**: same place, event and time. W0 must ignore it.
- **Send bad payload**: unknown event, no `at`. W0 must answer 400.
- **Send mock couples** (W16): mixed countries, time zones, sources (deck mix) and consent, plus the five failure cases (no consent, missing time zone, duplicate event, partner joins mid-nudge, bad payload). All names are made up; all emails are `@example.com`.
- Event log with every payload and response.

## Event payload

The case starter-pack shape, plus `props` for what the workflows need:

```json
{
  "event": "partner_joined",
  "at": "2026-12-01T19:05:11.000Z",
  "place_id": "pl_di6hfty5qp",
  "user_id": "u_k2j9x0",
  "country": "CA",
  "timezone": "America/Toronto",
  "source": "invite",
  "channel": "web",
  "consent": { "email": true, "push": false },
  "props": { "role": "partner", "name": "Rohan", "email": "rohan@example.com", "device": "phone",
             "builder_user_id": "u_qmgllqy5qo", "builder_name": "Aanya", "hours_since_invite": 7.9 }
}
```

Header: `X-Soultied-Secret: <secret>`. A secret shipped in browser code is only a demo gate. In production, Soultied's
backend sends these events server-to-server.

## Deploy the frontend

It's static files: drag the folder onto Netlify Drop, or push to GitHub Pages or Vercel. Then:

1. Set `WEBHOOK_URL` and `SECRET` in `js/config.js` (or in the drawer).
2. Add the site's origin to the n8n Webhook node's **Allowed Origins (CORS)**.
3. Set n8n's `SITE_URL` to the deployed address, so invite links in emails point at it.

## Files

```
index.html, css/style.css     the room UI (px-box, px-btn, … same recipe as the live site)
js/room.js                    pixel-art renderer: scene, characters, empty seat, fire, lighting + dither
js/app.js                     onboarding, invite, partner page, letters, watch, games, Plus, Us, Demo drawer
js/events.js                  payload builder + webhook client + log
js/mock.js                    mock couples (W16)
js/config.js                  webhook URL, secret, prices, letters, services
tools/mock_webhook.py         a stand-in W0 for testing without n8n
n8n/GUIDE.md                  step-by-step build of every workflow
n8n/code/*.js                 the Code-node logic, one file per node (+ test_harness.mjs)
n8n/sheets/*.csv              tab headers, mock code vault, sample public posts
```
