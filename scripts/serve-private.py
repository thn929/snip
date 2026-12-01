#!/usr/bin/env python3
"""Loopback-only static website/installer preview, exposed by existing Tailscale Serve."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import re
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1] / 'web'
class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.mjs': 'text/javascript', '.apk': 'application/vnd.android.package-archive'}
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)
    def do_GET(self):
        if self.path.split('?', 1)[0] == '/platform/browser-gate.mjs':
            # Private simulation hosts never enter the shared source or builds.
            config_path = ROOT.parent / '.local' / 'preview.json'
            config = json.loads(config_path.read_text()) if config_path.exists() else {}
            hosts = ['localhost', '127.0.0.1', *config.get('browserPreviewHosts', [])]
            source = (ROOT / 'platform' / 'browser-gate.mjs').read_text()
            source = source.replace("['localhost', '127.0.0.1'].includes(hostname)", json.dumps(hosts) + '.includes(hostname)')
            body = source.encode()
            self.send_response(200)
            self.send_header('Content-Type', 'text/javascript')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def list_directory(self, path):
        self.send_error(403)
        return None
    def end_headers(self):
        # Only fingerprinted, bundled samples can be reused between loads.
        sample = re.fullmatch(r'/assets/sample-feed\.[0-9a-f]{12}\.png', urlsplit(self.path).path)
        self.send_header('Cache-Control', 'private, max-age=31536000, immutable' if sample else 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Content-Security-Policy', "frame-ancestors 'none'")
        super().end_headers()
if __name__ == '__main__':
    print('snip private preview: http://127.0.0.1:8800', flush=True)
    ThreadingHTTPServer(('127.0.0.1', 8800), Handler).serve_forever()
