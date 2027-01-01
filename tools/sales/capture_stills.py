"""Capture the sales page's phone stills from the live sample (send-22).

Real captures of the live sample pages, never mock-ups: headless Chrome at a phone's size (390 x 844, 2x),
driven over the DevTools socket with the standard library only (no packages to install).

    python tools/sales/capture_stills.py [--base https://wedding-platform-nd.pages.dev] [--chrome PATH] [--tour]

Writes apps/web/public/marketing/sales-*.webp (and .avif): the opened invitation, the reply (RSVP) and the
guest list the replies land on. With --tour (the feature tour, sales-02): tour-*.webp and .avif, the guests'
night-before guide on a phone, and the sample couple's guest list, seating plan, meals and invitation editor on a
computer (1280 x 800). Only the sample (Harriet & Theo, made-up guests): never a real couple.
"""

import argparse
import base64
import io
import json
import os
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.request

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'apps', 'web', 'public', 'marketing'))
W, H, SCALE = 390, 844, 2


class Ws:
    """A minimal WebSocket client (text frames only), enough for the DevTools protocol on localhost."""

    def __init__(self, url):
        assert url.startswith('ws://')
        hostport, path = url[5:].split('/', 1)
        host, port = hostport.split(':')
        self.s = socket.create_connection((host, int(port)))
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall(
            f'GET /{path} HTTP/1.1\r\nHost: {hostport}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
            f'Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n'.encode()
        )
        buf = b''
        while b'\r\n\r\n' not in buf:
            buf += self.s.recv(4096)
        self.rest = buf.split(b'\r\n\r\n', 1)[1]
        self.n = 0

    def _read(self, n):
        while len(self.rest) < n:
            chunk = self.s.recv(1 << 20)
            if not chunk:
                raise ConnectionError('closed')
            self.rest += chunk
        out, self.rest = self.rest[:n], self.rest[n:]
        return out

    def send(self, obj):
        data = json.dumps(obj).encode()
        head = bytearray([0x81])
        n = len(data)
        if n < 126:
            head.append(0x80 | n)
        elif n < 65536:
            head += bytes([0x80 | 126]) + struct.pack('>H', n)
        else:
            head += bytes([0x80 | 127]) + struct.pack('>Q', n)
        mask = os.urandom(4)
        head += mask
        self.s.sendall(bytes(head) + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def recv(self):
        msg = b''
        while True:
            b1, b2 = self._read(2)
            n = b2 & 0x7F
            if n == 126:
                n = struct.unpack('>H', self._read(2))[0]
            elif n == 127:
                n = struct.unpack('>Q', self._read(8))[0]
            msg += self._read(n)
            if b1 & 0x80:
                return json.loads(msg)

    def call(self, method, **params):
        self.n += 1
        self.send({'id': self.n, 'method': method, 'params': params})
        while True:
            m = self.recv()
            if m.get('id') == self.n:
                if 'error' in m:
                    raise RuntimeError(f'{method}: {m["error"]}')
                return m.get('result', {})


def chrome_path(given):
    for p in [given, r'C:\Program Files\Google\Chrome\Application\chrome.exe', r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']:
        if p and os.path.exists(p):
            return p
    sys.exit('No Chrome found: pass --chrome')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default='https://wedding-platform-nd.pages.dev')
    ap.add_argument('--chrome', default='')
    ap.add_argument('--tour', action='store_true')
    ap.add_argument('--journey', action='store_true')
    a = ap.parse_args()
    port = 9333
    profile = tempfile.mkdtemp(prefix='yl-capture-')
    proc = subprocess.Popen([chrome_path(a.chrome), '--headless=new', f'--remote-debugging-port={port}', f'--user-data-dir={profile}', '--hide-scrollbars', '--mute-audio', 'about:blank'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(50):
            try:
                tabs = json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json'))
                page = next(t for t in tabs if t['type'] == 'page')
                break
            except Exception:
                time.sleep(0.2)
        ws = Ws(page['webSocketDebuggerUrl'])
        ws.call('Page.enable')
        ws.call('Emulation.setDeviceMetricsOverride', width=W, height=H, deviceScaleFactor=SCALE, mobile=True)
        ws.call('Emulation.setTouchEmulationEnabled', enabled=True)
        ws.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-reduced-motion', 'value': 'no-preference'}])

        def go(url, wait=4.0):
            ws.call('Page.navigate', url=url)
            time.sleep(wait)

        def js(expr):
            r = ws.call('Runtime.evaluate', expression=expr, awaitPromise=True, returnByValue=True)
            return r.get('result', {}).get('value')

        def tap(x, y):
            for t in ('mousePressed', 'mouseReleased'):
                ws.call('Input.dispatchMouseEvent', type=t, x=x, y=y, button='left', clickCount=1)

        def shot_as(name, widths):
            png = base64.b64decode(ws.call('Page.captureScreenshot', format='png')['data'])
            img = Image.open(io.BytesIO(png)).convert('RGB')
            os.makedirs(OUT, exist_ok=True)
            for w in widths:
                im = img if img.width == w else img.resize((w, round(img.height * w / img.width)), Image.LANCZOS)
                im.save(os.path.join(OUT, f'{name}-{w}.webp'), 'WEBP', quality=80, method=6)
                im.save(os.path.join(OUT, f'{name}-{w}.avif'), 'AVIF', quality=58)
            print('wrote', name, img.size)

        def shot(name):
            png = base64.b64decode(ws.call('Page.captureScreenshot', format='png')['data'])
            img = Image.open(io.BytesIO(png)).convert('RGB')
            os.makedirs(OUT, exist_ok=True)
            for w in (W, W * SCALE):
                im = img if img.width == w else img.resize((w, round(img.height * w / img.width)), Image.LANCZOS)
                im.save(os.path.join(OUT, f'{name}-{w}.webp'), 'WEBP', quality=82, method=6)
                im.save(os.path.join(OUT, f'{name}-{w}.avif'), 'AVIF', quality=60)
            print('wrote', name, img.size)

        if a.tour:
            return tour(ws, go, js, shot_as, a.base)
        if a.journey:
            return journey(ws, go, js, shot_as, a.base)
        # 1. The invitation, opened by a tap on the seal (the card in full view).
        go(f'{a.base}/demo?embed=1&sales=1', 5)
        tap(W / 2, H / 2)
        time.sleep(7)
        js('document.querySelectorAll("[data-music],button[aria-label^=Music]").forEach(e => e.style.visibility = "hidden")')
        shot('sales-invite-open')
        # 2. The reply, further down the same invitation.
        js("""(() => { const b = [...document.querySelectorAll('button')].find(x => /Yes, I'll be there/.test(x.textContent) && x.getBoundingClientRect().height); if (!b) return false;
              const s = document.getElementById('inv-scroll') || document.scrollingElement; const r = b.getBoundingClientRect(); s.scrollBy(0, r.top - 330); return true; })()""")
        time.sleep(1.5)
        shot('sales-step-rsvp')
        # 3. The guest list in the sample couple's app (the trial gate skipped, as the sample does).
        go(f'{a.base}/admin/demo/wedding/guests', 2)
        js("localStorage.setItem('yl.trial','1')")
        go(f'{a.base}/admin/demo/wedding/guests', 6)
        shot('sales-step-list')
    finally:
        proc.terminate()


def tour(ws, go, js, shot_as, base):
    """The feature tour's stills: the guests' guide on a phone, then the couple's app on a computer."""
    hide = 'document.querySelectorAll("[data-music],button[aria-label^=Music],[data-sample-banner]").forEach(e => e.style.visibility = "hidden")'
    # The night-before guide, as a guest sees it on their phone.
    go(f'{base}/demo/tomorrow', 6)
    js(hide)
    shot_as('tour-guide', (W, W * SCALE))
    # The couple's app on a computer: 1280 x 800, at 1x (shown up to 640 px wide on the page, sharp at 2x there).
    ws.call('Emulation.setDeviceMetricsOverride', width=1280, height=800, deviceScaleFactor=1, mobile=False)
    ws.call('Emulation.setTouchEmulationEnabled', enabled=False)
    go(f'{base}/admin/demo/wedding/guests', 2)
    js("localStorage.setItem('yl.trial','1')")
    for name, path in (('tour-guests', 'guests'), ('tour-seating', 'seating'), ('tour-editor', 'pages')):
        go(f'{base}/admin/demo/wedding/{path}', 7)
        js('document.querySelectorAll(\'[role=region][aria-label="Sample wedding"]\').forEach(e => e.style.visibility = "hidden")')
        shot_as(name, (640, 1280))


def journey(ws, go, js, shot_as, base):
    """The walkthrough's stills (sales-03): each step's screen in the sample, on a phone (390 x 844, 2x) and on a
    computer (1280 x 800). journey-<step>-390/780 (phone) and -640/1280 (computer). Only the sample."""
    hide = ('document.querySelectorAll(\'[role=region][aria-label="Sample wedding"],[data-sample-banner],[data-music],button[aria-label^=Music]\')'
            '.forEach(e => e.style.visibility = "hidden")')
    steps = (
        ('journey-home', '/admin/demo/wedding/overview', 7),
        ('journey-editor', '/admin/demo/wedding/pages', 8),
        ('journey-meals', '/admin/demo/wedding/dietary', 7),
        ('journey-guests', '/admin/demo/wedding/guests', 7),
        ('journey-seating', '/admin/demo/wedding/seating', 8),
        ('journey-print', '/demo/seating-pdf', 6),
        ('journey-thanks', '/demo/thanks', 7),
    )
    go(f'{base}/admin/demo/wedding/overview', 2)
    js("localStorage.setItem('yl.trial','1')")
    for name, path, wait in steps:
        go(f'{base}{path}', wait)
        js(hide)
        time.sleep(0.5)
        shot_as(name, (W, W * SCALE))
    ws.call('Emulation.setDeviceMetricsOverride', width=1280, height=800, deviceScaleFactor=1, mobile=False)
    ws.call('Emulation.setTouchEmulationEnabled', enabled=False)
    for name, path, wait in steps:
        go(f'{base}{path}', wait)
        js(hide)
        time.sleep(0.5)
        shot_as(name, (640, 1280))


if __name__ == '__main__':
    main()
