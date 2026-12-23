#!/usr/bin/env python3
"""
Hardware dashboard for the anti-theft alarm, served on this computer.

Reads the Arduino over USB (it must run arduino/bench_test/bench_test.ino)
and serves a live page at http://localhost:8765 . No extra packages needed.

Usage:
    python3 tools/bench_dashboard.py [/dev/ttyACM0] [--no-browser]
"""

import json
import os
import select
import sys
import termios
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
PORT = ARGS[0] if ARGS else "/dev/ttyACM0"
OPEN_BROWSER = "--no-browser" not in sys.argv
HTTP_PORT = 8765
PAGE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "bench_dashboard.html")

lock = threading.Lock()
version = 0
fd = None
samples = None  # list while calibrating

state = {
    "connected": False,
    "reed": None, "reed_changes": 0,
    "shock_total": 0, "shock_last": 0,
    "ldr": None, "ldr_min": None, "ldr_max": None, "ldr_history": [],
    "laser": False, "led": "off", "buzzer": False,
    "threshold": None, "beam_high": None, "beam_blocked": None, "beam_breaks": 0,
    "keys_seen": [], "last_key": None, "last_key_time": 0, "keys_typed": "",
    "ir": [], "log": [],
}


def bump():
    global version
    version += 1


def event(text):
    state["log"].insert(0, {"t": time.time(), "text": text})
    del state["log"][100:]


def open_port():
    f = os.open(PORT, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)
    a = termios.tcgetattr(f)
    a[0] = a[1] = a[3] = 0
    a[2] = termios.CS8 | termios.CREAD | termios.CLOCAL
    a[4] = a[5] = termios.B9600
    termios.tcsetattr(f, termios.TCSANOW, a)
    return f


def send(cmd):
    if fd is not None:
        try:
            os.write(fd, cmd.encode())
        except OSError:
            pass


def handle(line):
    s = state
    if line.startswith("S "):
        try:
            f = dict(kv.split("=", 1) for kv in line[2:].split() if "=" in kv)
            reed, shock, ldr = int(f["reed"]), int(f["shock"]), int(f["ldr"])
        except (KeyError, ValueError):
            return
        s["laser"] = f.get("laser") == "1"
        if s["reed"] is not None and reed != s["reed"]:
            s["reed_changes"] += 1
            event(f"Mini reed: D2 = {reed}")
        s["reed"] = reed
        if shock:
            s["shock_total"] += shock
            s["shock_last"] = time.time()
            event(f"Shock: golpe ({shock} pulsos)")
        s["ldr"] = ldr
        s["ldr_min"] = ldr if s["ldr_min"] is None else min(s["ldr_min"], ldr)
        s["ldr_max"] = ldr if s["ldr_max"] is None else max(s["ldr_max"], ldr)
        s["ldr_history"].append(ldr)
        del s["ldr_history"][:-300]
        if samples is not None:
            samples.append(ldr)
        if s["threshold"] is not None and s["laser"] and samples is None:
            blocked = ldr < s["threshold"] if s["beam_high"] else ldr > s["threshold"]
            if s["beam_blocked"] is not None and blocked != s["beam_blocked"]:
                if blocked:
                    s["beam_breaks"] += 1
                event(f"Láser: haz {'CORTADO' if blocked else 'OK'} (lectura {ldr})")
            s["beam_blocked"] = blocked
    elif line.startswith("K "):
        k = line[2:].strip()
        if k not in s["keys_seen"]:
            s["keys_seen"].append(k)
        s["last_key"], s["last_key_time"] = k, time.time()
        s["keys_typed"] = (s["keys_typed"] + k)[-30:]
        event(f"Teclado: {k}")
    elif line.startswith("I "):
        s["ir"].insert(0, {"t": time.time(), "code": line[2:]})
        del s["ir"][8:]
        event(f"IR: {line[2:]}")
    elif "READY" in line:
        event("Arduino listo")


def serial_loop():
    global fd
    buf = b""
    while True:
        if fd is None:
            try:
                fd = open_port()
                with lock:
                    state["connected"] = True
                    event(f"Conectado a {PORT} (el Arduino se reinicia, ~2 s)")
                    bump()
            except OSError:
                with lock:
                    if state["connected"]:
                        state["connected"] = False
                        bump()
                time.sleep(1)
                continue
        try:
            r, _, _ = select.select([fd], [], [], 0.2)
            if r:
                data = os.read(fd, 4096)
                if not data:
                    raise OSError("closed")
                buf += data
        except BlockingIOError:
            continue
        except OSError:
            try:
                os.close(fd)
            except OSError:
                pass
            fd = None
            with lock:
                state["connected"] = False
                event("Arduino desconectado")
                bump()
            continue
        while b"\n" in buf:
            line, buf = buf.split(b"\n", 1)
            line = line.decode(errors="replace").strip()
            if line:
                with lock:
                    handle(line)
                    bump()


def calibrate():
    global samples

    def measure():
        global samples
        time.sleep(0.4)
        with lock:
            samples = []
        time.sleep(0.6)
        with lock:
            vals, samples = samples, None
        return sum(vals) / len(vals) if vals else None

    with lock:
        event("Calibrando el láser: no tapes el haz…")
        bump()
    send("l")
    off = measure()
    send("L")
    on = measure()
    with lock:
        if off is None or on is None or abs(on - off) < 50:
            state["threshold"] = None
            event(f"Calibración falló: con láser {on and round(on)}, sin láser {off and round(off)}. "
                  "El haz no llega a la fotorresistencia.")
        else:
            state["threshold"] = int((on + off) / 2)
            state["beam_high"] = on > off
            state["beam_blocked"] = None
            event(f"Láser calibrado: con haz {round(on)}, sin haz {round(off)}, umbral {state['threshold']}")
        bump()


def command(action):
    s = state
    if action in ("red", "green", "blue", "off"):
        send({"red": "R", "green": "G", "blue": "B", "off": "0"}[action])
        s["led"] = action
    elif action == "buzzer_on":
        send("Z")
        s["buzzer"] = True
    elif action == "buzzer_off":
        send("z")
        s["buzzer"] = False
    elif action == "beep":
        send("Z")
        threading.Timer(0.2, lambda: send("Z" if s["buzzer"] else "z")).start()
    elif action == "laser_on":
        send("L")
    elif action == "laser_off":
        send("l")
    elif action == "calibrate":
        threading.Thread(target=calibrate, daemon=True).start()
    elif action == "clear":
        s.update(reed_changes=0, shock_total=0, beam_breaks=0, keys_seen=[], keys_typed="",
                 ir=[], log=[], ldr_min=s["ldr"], ldr_max=s["ldr"])
    else:
        return False
    bump()
    return True


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/":
            with open(PAGE, "rb") as f:
                body = f.read()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif path == "/events":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            seen = -1
            try:
                while True:
                    with lock:
                        if version != seen:
                            seen = version
                            payload = json.dumps(dict(state, now=time.time()))
                        else:
                            payload = None
                    if payload:
                        self.wfile.write(f"data: {payload}\n\n".encode())
                    else:
                        self.wfile.write(b": ping\n\n")
                    self.wfile.flush()
                    time.sleep(0.1)
            except (BrokenPipeError, ConnectionResetError):
                pass
        else:
            self.send_error(404)

    def do_POST(self):
        u = urlparse(self.path)
        if u.path != "/cmd":
            self.send_error(404)
            return
        action = parse_qs(u.query).get("do", [""])[0]
        with lock:
            ok = command(action)
        self.send_response(200 if ok else 400)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps({"ok": ok}).encode())


def main():
    threading.Thread(target=serial_loop, daemon=True).start()
    server = ThreadingHTTPServer(("127.0.0.1", HTTP_PORT), Handler)
    server.daemon_threads = True
    url = f"http://localhost:{HTTP_PORT}"
    print(f"Dashboard en {url}  (Ctrl+C para salir)")
    if OPEN_BROWSER:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        send("0zl")
        print("\nChau")


if __name__ == "__main__":
    main()
