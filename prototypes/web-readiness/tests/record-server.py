"""Loopback test server. The one-shot nonce permits a local browser to save its measured report."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sys

port, directory, nonce, target = sys.argv[1:]
target = Path(target)


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        if self.path != f"/result/{nonce}" or self.headers.get("Origin") != f"http://127.0.0.1:{port}":
            self.send_error(404)
            return
        size = int(self.headers.get("Content-Length", 0))
        if not 0 < size < 262144:
            self.send_error(413)
            return
        report = json.loads(self.rfile.read(size))
        try:
            with target.open("x") as output:
                json.dump(report, output, indent=2, ensure_ascii=False)
                output.write("\n")
        except FileExistsError:
            self.send_error(409)
            return
        self.send_response(201)
        self.end_headers()


with ThreadingHTTPServer(("127.0.0.1", int(port)), partial(Handler, directory=directory)) as server:
    server.serve_forever()
