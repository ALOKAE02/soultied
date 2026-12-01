"""A stand-in for the n8n W0 webhook, for testing the site before n8n is set up.

It behaves like W0 is meant to: checks the secret header, validates the 9 events,
dedupes on place_id + event + at, answers CORS preflight, and prints every event.

    python tools/mock_webhook.py            # listens on http://localhost:5678
Then point the Demo drawer at http://localhost:5678/webhook/soultied/events
"""
import json
import sys
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SECRET_HEADER = "X-Soultied-Secret"
SECRET = "change-me-cosy-secret"
EVENTS = {
    "signed_up", "place_created", "invite_shared", "partner_joined", "letter_opened",
    "movie_night_started", "limit_reached", "plus_started", "went_quiet", "prefs_changed",
}
REQUIRED = ["event", "at", "place_id", "user_id", "country", "timezone", "source", "channel", "consent"]
seen = set()


class Handler(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin") or "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, " + SECRET_HEADER)

    def _reply(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length)
        if self.headers.get(SECRET_HEADER) != SECRET:
            return self._reply(403, {"ok": False, "error": "bad secret"})
        try:
            body = json.loads(raw or b"{}")
        except json.JSONDecodeError:
            return self._reply(400, {"ok": False, "error": "not json"})
        if self.path.endswith("/delete"):
            print(f"[delete] {body}")
            return self._reply(200, {"ok": True, "deleted": body.get("place_id")})
        missing = [k for k in REQUIRED if k not in body]
        if missing or body.get("event") not in EVENTS:
            print(f"[400] {body.get('event')} missing={missing}")
            return self._reply(400, {"ok": False, "error": "invalid payload", "missing": missing})
        try:
            datetime.fromisoformat(body["at"].replace("Z", "+00:00"))
        except ValueError:
            return self._reply(400, {"ok": False, "error": "at is not ISO time"})
        key = f"{body['place_id']}|{body['event']}|{body['at']}"
        if key in seen:
            print(f"[dup] {key}")
            return self._reply(200, {"ok": True, "duplicate": True})
        seen.add(key)
        flags = []
        if not body.get("timezone"):
            flags.append("tz_flag")
        if not body.get("consent", {}).get("email"):
            flags.append("no_email_consent")
        print(f"[ok ] {body['event']:<20} {body['place_id']:<28} {body.get('props', {}).get('name', '')} {' '.join(flags)}")
        return self._reply(200, {"ok": True, "duplicate": False, "flags": flags})

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5678
    print(f"mock W0 listening on http://localhost:{port}/webhook/soultied/events")
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
