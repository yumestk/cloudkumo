"""Loopback-only QA server with a nested static mount, test instrumentation and optional reports."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import sys
from urllib.parse import urlsplit

port, directory, *output_arg = sys.argv[1:]
output = Path(output_arg[0]) if output_arg else None
root = Path(directory).resolve()
tests = Path(__file__).resolve().parent
instrument = """<script>
window.qaWorkers = { created: 0, terminated: 0, unexpected: 0 };
window.qaFast = false;
window.qaDelayNext = 0;
{
  const nativeTimeout = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...args) =>
    nativeTimeout(fn, window.qaFast && [110, 220, 440].includes(ms) ? 0 : ms, ...args);
  window.Worker = class extends Worker {
    constructor(...args) {
      super(...args);
      window.qaWorkers.created += 1;
      this.qaId = 0;
      this.qaEnded = false;
    }
    postMessage(message, ...args) {
      this.qaId = message.id;
      super.postMessage(message, ...args);
    }
    set onmessage(listener) {
      super.onmessage = event => {
        if (event.data.id !== this.qaId) window.qaWorkers.unexpected++;
        const delay = window.qaDelayNext;
        if (!delay) listener(event);
        else {
          window.qaDelayNext = 0;
          nativeTimeout(() => listener(event), delay);
        }
      };
    }
    terminate() {
      if (!this.qaEnded) window.qaWorkers.terminated += 1;
      this.qaEnded = true;
      super.terminate();
    }
  };
}
</script>"""


class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        requested = urlsplit(path).path
        if requested in ("/qa/qa.html", "/qa/qa-page.mjs"):
            return str(tests / ("qa-page.html" if requested.endswith(".html") else "qa-page.mjs"))
        if requested.startswith("/qa/"):
            return super().translate_path(requested.removeprefix("/qa"))
        return str(root / ".qa-no-root-fallback")

    def do_GET(self):
        path = urlsplit(self.path)
        if path.path == "/qa/" and "instrument=1" in path.query:
            content = (root / "index.html").read_text().replace("</head>", instrument + "</head>", 1).encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)
            return
        super().do_GET()

    def do_POST(self):
        if output is None or self.path != "/qa/results" or self.headers.get("Origin") != f"http://127.0.0.1:{port}":
            self.send_error(404)
            return
        size = self.headers.get("Content-Length", "0")
        if not size.isdecimal() or not 0 < int(size) < 1024 * 1024:
            self.send_error(413)
            return
        obj = json.loads(self.rfile.read(int(size)))
        try:
            with output.open("x") as stream:
                json.dump(obj, stream, indent=2, ensure_ascii=False)
                stream.write("\n")
        except FileExistsError:
            self.send_error(409)
            return
        self.send_response(201)
        self.end_headers()


with ThreadingHTTPServer(("127.0.0.1", int(port)), partial(Handler, directory=root)) as server:
    print(f"Listening on http://127.0.0.1:{port}/qa/", flush=True)
    server.serve_forever()
