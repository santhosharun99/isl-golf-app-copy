"""Opens the copy to a phone on the same Wi-Fi, only through a link with a secret code. Pressing Enter switches it off.
The app and its database keep listening on this computer only; this program stands in front of them."""
import hmac, http.client, http.server, ipaddress, json, os, base64, re, secrets, socket, subprocess, sys, threading, urllib.parse
from http.cookies import SimpleCookie
import serve
PORT, HOURS, CODE = 8090, 3, secrets.token_urlsafe(16)
DB = ("127.0.0.1", 54321)
PASS = re.compile(r"^/(auth|rest|storage|functions)/v1/")
SKIP = {"host", "cookie", "connection", "keep-alive", "transfer-encoding", "content-length", "upgrade", "te", "trailer", "proxy-authorization", "x-forwarded-for", "x-forwarded-host", "x-real-ip", "accept-encoding"}
WAIT = b"""<!doctype html><meta name=viewport content="width=device-width"><title>ISL Golf App</title><body style="font:20px/1.5 system-ui;margin:40px 24px"><h1 style="font-size:26px">Scan the code again</h1><p>This phone does not have today's link. On the Mac, double-click Open On Phone, then scan the code with this phone's camera.</p>"""

def master(headers, query):
    """True for the database's master keys. A phone never needs one."""
    q = urllib.parse.parse_qs(query)
    for v in (*headers.get_all("apikey", []), *headers.get_all("Authorization", []), *q.get("apikey", []), *q.get("jwt", []), *q.get("access_token", [])):
        v = v.split(" ")[-1]
        if v.startswith("sb_secret_"): return True
        if v.count(".") == 2:
            try:
                b = v.split(".")[1]; role = json.loads(base64.urlsafe_b64decode(b + "=" * (-len(b) % 4))).get("role")
            except Exception: return True
            if role not in ("anon", "authenticated"): return True
    return False

class H(serve.H):
    def ok(self):
        try: c = SimpleCookie(self.headers.get("Cookie", "")).get("islphone")
        except Exception: c = None
        return bool(c) and hmac.compare_digest(c.value.encode(), CODE.encode())
    def say(self, code, body=b"", kind="text/html; charset=utf-8", extra=()):
        self.send_response(code)
        for k, v in (("Content-Type", kind), ("Content-Length", str(len(body))), ("Cache-Control", "no-store"), *extra): self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD": self.wfile.write(body)
    def any(self):
        path = self.path.split("?")[0]
        if self.command == "GET" and path.startswith("/open/"):
            if not hmac.compare_digest(path[6:].encode(), CODE.encode()): return self.say(403, WAIT)
            return self.say(303, extra=(("Location", "/index.html"), ("Set-Cookie", f"islphone={CODE}; Path=/; HttpOnly; SameSite=Lax; Max-Age={HOURS * 3600}")))
        if not self.ok(): return self.say(403, WAIT)
        clean = urllib.parse.unquote(path)
        if PASS.match(path) and ".." not in clean and "//" not in clean and not clean.startswith("/auth/v1/admin") and not master(self.headers, self.path.partition("?")[2]): return self.forward()
        if self.command not in ("GET", "HEAD") or PASS.match(path): return self.say(403)
        if path == "/": return self.say(303, extra=(("Location", "/index.html"),))
        if path == "/config.js":
            with open(os.path.join(serve.ROOT, "config.js"), encoding="utf-8") as f: s = f.read()
            return self.say(200, s.replace('"http://127.0.0.1:54321"', "location.origin").encode(), "text/javascript; charset=utf-8")
        return super().do_GET() if self.command == "GET" else super().do_HEAD()
    do_GET = do_HEAD = do_POST = do_PUT = do_PATCH = do_DELETE = do_OPTIONS = any
    def forward(self):
        try: n = int(self.headers.get("Content-Length") or 0)
        except ValueError: n = -1
        if not 0 <= n <= 60_000_000: return self.say(413)
        body = self.rfile.read(n) if n else None
        c = http.client.HTTPConnection(*DB, timeout=120)
        try:
            c.request(self.command, self.path, body, {k: v for k, v in self.headers.items() if k.lower() not in SKIP})
            r = c.getresponse(); data = r.read()
        except (OSError, http.client.HTTPException): return self.say(502)
        finally: c.close()
        self.send_response_only(r.status)
        for k, v in r.getheaders():
            if k.lower() not in SKIP: self.send_header(k, v)
        self.send_header("Content-Length", r.getheader("Content-Length", "0") if self.command == "HEAD" else str(len(data)))
        self.end_headers()
        if self.command != "HEAD": self.wfile.write(data)

class S(http.server.ThreadingHTTPServer):
    daemon_threads = True
    def handle_error(self, *a): pass   # a phone that walks away mid-download is not a fault

def address():
    """This computer's own address on the home or office network."""
    found = []
    if sys.platform == "darwin":
        for i in ("en0", "en1", "en2"):
            found.append(subprocess.run(["/usr/sbin/ipconfig", "getifaddr", i], capture_output=True, text=True).stdout.strip())
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try: s.connect(("192.0.2.1", 9)); found.append(s.getsockname()[0])
    except OSError: pass
    finally: s.close()
    for a in found:
        if a and any(ipaddress.ip_address(a) in ipaddress.ip_network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")): return a

def stop(why):
    print("\nPROBLEM: " + why); sys.exit(1)

if __name__ == "__main__":
    ip = address() or stop("This Mac is not on a Wi-Fi network. Join the same Wi-Fi as your phone, then try again.")
    for port in (DB[1], 54322):
        try: socket.create_connection((ip, port), 1).close()
        except OSError: continue
        stop("The copy's database can be reached from the Wi-Fi without the code, so the phone link was not opened. Please tell Claude.")
    try: server = S((ip, PORT), H)
    except OSError: stop("The phone link is already open in another window. Close that window first.")
    threading.Thread(target=server.serve_forever, daemon=True).start()
    if sys.platform == "darwin": subprocess.Popen(["/usr/bin/caffeinate", "-i", "-w", str(os.getpid())])
    link = f"http://{ip}:{PORT}/open/{CODE}"; page = f"http://127.0.0.1:8080/phone.html#{link}"
    print(f"\nThe app is open to your phone.\n\n1. Put your phone on the same Wi-Fi as this Mac.\n2. Scan the code on the page that just opened, with the phone's camera.\n   Or type this link in the phone's browser:\n   {link}\n\nOnly someone on this Wi-Fi who has this link can open it.\nIt switches off by itself after {HOURS} hours, or when you close this window.", flush=True)
    if sys.platform == "darwin": subprocess.run(["/usr/bin/open", page])
    else: print(page, flush=True)
    done = threading.Event(); threading.Timer(HOURS * 3600, done.set).start()
    if sys.stdin.isatty():
        print("\nPress Enter to switch it off now.", flush=True)
        threading.Thread(target=lambda: (sys.stdin.readline(), done.set()), daemon=True).start()
    try: done.wait()
    except KeyboardInterrupt: pass
    server.shutdown(); print("The phone link is off.", flush=True); os._exit(0)
