import os, sys, json
from http.server import BaseHTTPRequestHandler, HTTPServer
sys.path.insert(0, "repo"); sys.path.insert(0, ".")
import ag_runner, alg_runner
class H(BaseHTTPRequestHandler):
    def _h(self):
        self.send_header("Access-Control-Allow-Origin", "*"); self.send_header("Access-Control-Allow-Headers", "*")
    def do_OPTIONS(self):
        self.send_response(204); self._h(); self.end_headers()
    def do_GET(self):            # the page's porism/porism.wasm (the harness points at it)
        if self.path != "/porism.wasm": self.send_response(404); self._h(); self.end_headers(); return
        data = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "porism", "porism.wasm"), "rb").read()
        self.send_response(200); self._h(); self.send_header("Content-Type", "application/wasm"); self.end_headers(); self.wfile.write(data)
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"])).decode()
        mod = alg_runner if self.path.startswith("/alg") else ag_runner
        out = mod.run_json(body)
        self.send_response(200); self._h(); self.send_header("Content-Type", "application/json"); self.end_headers()
        self.wfile.write(out.encode())
    def log_message(self, *a): pass
HTTPServer(("127.0.0.1", 8766), H).serve_forever()
