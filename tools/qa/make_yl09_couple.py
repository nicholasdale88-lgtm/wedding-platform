"""
YL-09: Sentinel's seeded QA test couple. One account with two events (so the event switcher shows), fake
emails only (test+yl09-<stamp>@example.invalid, a domain that can never receive mail), "TEST" in the couple's
names. The server treats any wedding whose owner signs in with an .invalid address as a test wedding: no email
and no text is ever sent for it (apps/api/src/lib/qaTest.ts), and the admin shows a TEST label.

Run it yourself, once:

    python make_yl09_couple.py                                  # the live site
    python make_yl09_couple.py http://localhost:5173

It writes the sign-in email and a fresh random passcode to a notes file OUTSIDE the repository (by default
%USERPROFILE%\\Documents\\YesList-QA\\yl09-login.local.json; pass a second argument to choose another path),
and prints only that file's path, never the passcode.
"""
import http.cookiejar
import json
import os
import secrets
import sys
import time
import urllib.error
import urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'https://wedding-platform-nd.pages.dev').rstrip('/')
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.expanduser('~'), 'Documents', 'YesList-QA', 'yl09-login.local.json')
stamp = time.strftime('%Y%m%d%H%M')
jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def passcode():
    alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'
    return '-'.join(''.join(secrets.choice(alphabet) for _ in range(5)) for _ in range(4))


def post(path, body):
    # Its own User-Agent: Cloudflare refuses Python's default one (error 1010).
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode(), headers={'content-type': 'application/json', 'user-agent': 'yes-list-qa-setup/1.0'}, method='POST')
    try:
        with opener.open(req) as r:
            return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b'{}')
        except ValueError:
            return e.code, {}


email = f'test+yl09-{stamp}@example.invalid'
code = passcode()
status, res = post('/api/a/signup', {'firstName': 'Harriet TEST', 'partnerName': 'Theo TEST', 'email': email, 'passcode': code, 'date': '2027-11-18', 'guests': 50})
if status != 200:
    sys.exit(f'Sign-up failed: {status} {res.get("error", {}).get("message", "")}')
first = res.get('weddingId', '')
status, res2 = post('/api/a/signup/another', {'name1': 'Harriet TEST', 'name2': 'Theo TEST', 'event': 'Engagement party (TEST)', 'date': '2027-05-01'})
if status != 200:
    sys.exit(f'The second event failed: {status} {res2.get("error", {}).get("message", "")} (the account was made; sign in and add one under the event switcher)')

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, 'w', encoding='utf-8') as f:
    json.dump({'what': 'YL-09 QA test couple (TEST): two events; nothing is ever sent', 'site': BASE, 'signIn': f'{BASE}/admin', 'email': email, 'passcode': code, 'weddings': [first, res2.get('weddingId', '')], 'made': time.strftime('%Y-%m-%d %H:%M')}, f, indent=2)
print(OUT)
