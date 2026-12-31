"""Serves the app's own files to this computer only. Refuses the database, hidden and script files."""
import http.server, os, posixpath, urllib.parse
ROOT = os.path.dirname(os.path.abspath(__file__))
OK = {".html", ".js", ".css", ".webmanifest", ".png", ".jpg", ".jpeg", ".svg", ".ico", ".webp", ".woff2"}
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def send_head(self):
        p = posixpath.normpath(urllib.parse.unquote(self.path.split("?")[0].split("#")[0]))
        parts = [x for x in p.split("/") if x]
        if parts and (parts[0].lower() == "supabase" or any(x.startswith(".") for x in parts) or os.path.splitext(p)[1].lower() not in OK):
            self.send_error(404); return None
        self.fresh = True
        return super().send_head()
    def end_headers(self):   # browsers ask each time whether a file changed, so an update never mixes old and new files
        if getattr(self, "fresh", False): self.send_header("Cache-Control", "no-cache")
        super().end_headers()
    def log_message(self, *a): pass
if __name__ == "__main__":
    http.server.ThreadingHTTPServer(("127.0.0.1", 8080), H).serve_forever()
