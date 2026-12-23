#!/usr/bin/env python3
"""
Live hardware monitor for the anti-theft alarm (terminal UI, no extra packages).

Requires the Arduino to run arduino/bench_test/bench_test.ino.

Usage:
    python3 tools/bench_monitor.py [/dev/ttyACM0]

Keys:
    r g b   RGB LED red / green / blue      o   LED off
    z       buzzer on/off                   p   short beep
    l       laser on/off                    c   calibrate laser beam
    x       clear counters and log          q   quit
"""

import curses
import os
import select
import sys
import termios
import time

PORT = sys.argv[1] if len(sys.argv) > 1 else "/dev/ttyACM0"
KEYPAD = ["123", "456", "789", "*0#"]


class Arduino:
    def __init__(self, port):
        self.fd = os.open(port, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)
        a = termios.tcgetattr(self.fd)
        a[0] = a[1] = a[3] = 0
        a[2] = termios.CS8 | termios.CREAD | termios.CLOCAL
        a[4] = a[5] = termios.B9600
        termios.tcsetattr(self.fd, termios.TCSANOW, a)
        self.buf = b""

    def lines(self, timeout):
        out = []
        r, _, _ = select.select([self.fd], [], [], timeout)
        if r:
            try:
                self.buf += os.read(self.fd, 4096)
            except (BlockingIOError, OSError):
                pass
        while b"\n" in self.buf:
            line, self.buf = self.buf.split(b"\n", 1)
            line = line.decode(errors="replace").strip()
            if line:
                out.append(line)
        return out

    def send(self, cmd):
        os.write(self.fd, cmd.encode())


class State:
    def __init__(self):
        self.t0 = time.time()
        self.ready = False
        self.reed = None
        self.reed_changes = 0
        self.shock_total = 0
        self.shock_last = None
        self.ldr = None
        self.ldr_min = None
        self.ldr_max = None
        self.laser = False
        self.led = "off"
        self.buzzer = False
        self.beep_until = 0
        self.threshold = None      # (threshold, beam_is_high)
        self.beam_blocked = None
        self.beam_breaks = 0
        self.keys_seen = set()
        self.keys_typed = ""
        self.ir = []
        self.log = []
        self.samples = None        # list while calibrating

    def stamp(self):
        return time.strftime("%H:%M:%S")

    def event(self, text):
        self.log.append(f"{self.stamp()}  {text}")
        self.log = self.log[-200:]

    def handle(self, line):
        if line == "READY":
            self.ready = True
            self.event("Arduino listo")
            return
        if line.startswith("S "):
            f = dict(kv.split("=", 1) for kv in line[2:].split() if "=" in kv)
            try:
                reed, shock, ldr = int(f["reed"]), int(f["shock"]), int(f["ldr"])
                self.laser = f.get("laser") == "1"
            except (KeyError, ValueError):
                return
            self.ready = True
            if self.reed is not None and reed != self.reed:
                self.reed_changes += 1
                self.event(f"Reed: {'HIGH (1)' if reed else 'LOW (0)'}")
            self.reed = reed
            if shock:
                self.shock_total += shock
                self.shock_last = time.time()
                self.event(f"Shock: golpe ({shock} pulsos)")
            self.ldr = ldr
            self.ldr_min = ldr if self.ldr_min is None else min(self.ldr_min, ldr)
            self.ldr_max = ldr if self.ldr_max is None else max(self.ldr_max, ldr)
            if self.samples is not None:
                self.samples.append(ldr)
            if self.threshold and self.laser:
                th, high = self.threshold
                blocked = ldr < th if high else ldr > th
                if self.beam_blocked is not None and blocked != self.beam_blocked:
                    if blocked:
                        self.beam_breaks += 1
                    self.event(f"Láser: haz {'CORTADO' if blocked else 'OK'} (ldr={ldr})")
                self.beam_blocked = blocked
        elif line.startswith("K "):
            k = line[2:].strip()
            self.keys_seen.add(k)
            self.keys_typed = (self.keys_typed + k)[-24:]
            self.event(f"Teclado: {k}")
        elif line.startswith("I "):
            self.ir.insert(0, f"{self.stamp()}  {line[2:]}")
            self.ir = self.ir[:5]
            self.event(f"IR: {line[2:]}")


def bar(value, width, top=1023):
    n = int(round(width * value / top)) if value is not None else 0
    return "█" * n + "·" * (width - n)


def draw(scr, s, ard):
    scr.erase()
    h, w = scr.getmaxyx()
    C = curses.color_pair
    ok, bad, warn, dim, acc = C(1), C(2), C(3), C(4), C(5)

    def put(y, x, text, attr=0):
        if 0 <= y < h and x < w:
            scr.addstr(y, x, text[: max(0, w - x - 1)], attr)

    put(0, 0, " Monitor de hardware · alarma antirrobo ", curses.A_REVERSE | curses.A_BOLD)
    put(0, 44, f" {PORT}  {'conectado' if s.ready else 'esperando al Arduino…'} ", ok if s.ready else warn)

    y = 2
    put(y, 0, "SENSORES", curses.A_BOLD)
    y += 1
    # Reed
    if s.reed is None:
        put(y, 2, "Mini reed        —", dim)
    else:
        put(y, 2, "Mini reed        ")
        put(y, 19, f"D2 = {s.reed}", acc | curses.A_BOLD)
        put(y, 28, f"cambios: {s.reed_changes}", dim)
        put(y, 42, "(debería cambiar al acercar/alejar el imán)", dim)
    y += 1
    # Shock
    hit = s.shock_last and time.time() - s.shock_last < 1.0
    put(y, 2, "Shock            ")
    put(y, 19, "¡GOLPE!" if hit else "quieto ", (bad if hit else ok) | curses.A_BOLD)
    put(y, 28, f"pulsos totales: {s.shock_total}", dim)
    y += 1
    # LDR
    put(y, 2, "Fotorresistencia ")
    if s.ldr is not None:
        put(y, 19, f"{s.ldr:4d} ", acc | curses.A_BOLD)
        put(y, 24, bar(s.ldr, 30), acc)
        put(y, 56, f"min {s.ldr_min}  max {s.ldr_max}", dim)
    y += 1
    put(y, 2, "Haz del láser    ")
    if not s.threshold:
        put(y, 19, "sin calibrar: apuntá el láser y apretá c", warn)
    elif not s.laser:
        put(y, 19, "láser apagado", dim)
    else:
        blocked = s.beam_blocked
        put(y, 19, "CORTADO" if blocked else "OK     ", (bad if blocked else ok) | curses.A_BOLD)
        th, high = s.threshold
        put(y, 28, f"cortes: {s.beam_breaks}   umbral {th} ({'sube' if high else 'baja'} con luz)", dim)
    y += 2

    put(y, 0, "SALIDAS", curses.A_BOLD)
    y += 1
    led_attr = {"rojo": bad, "verde": ok, "azul": acc}.get(s.led, dim)
    put(y, 2, "LED RGB          ")
    put(y, 19, s.led.upper(), led_attr | curses.A_BOLD)
    put(y, 30, "[r] [g] [b] [o]", dim)
    y += 1
    buzzing = s.buzzer or time.time() < s.beep_until
    put(y, 2, "Buzzer           ")
    put(y, 19, "SONANDO" if buzzing else "apagado", (warn if buzzing else dim) | curses.A_BOLD)
    put(y, 30, "[z] prender/apagar  [p] beep", dim)
    y += 1
    put(y, 2, "Láser            ")
    put(y, 19, "PRENDIDO" if s.laser else "apagado", (bad if s.laser else dim) | curses.A_BOLD)
    put(y, 30, "[l] prender/apagar  [c] calibrar", dim)
    y += 2

    put(y, 0, "TECLADO", curses.A_BOLD)
    put(y, 20, "IR (últimos códigos)", curses.A_BOLD)
    for i, row in enumerate(KEYPAD):
        x = 2
        for k in row:
            seen = k in s.keys_seen
            put(y + 1 + i, x, f" {k} ", (C(6) if seen else dim) | (curses.A_BOLD if seen else 0))
            x += 4
    put(y + 5, 2, f"tipeado: {s.keys_typed}", dim)
    for i, code in enumerate(s.ir):
        put(y + 1 + i, 20, code, acc if i == 0 else dim)
    if not s.ir:
        put(y + 1, 20, "presioná un botón del control apuntando al receptor", dim)
    y += 7

    put(y, 0, "EVENTOS", curses.A_BOLD)
    room = h - y - 3
    for i, line in enumerate(s.log[-room:] if room > 0 else []):
        put(y + 1 + i, 2, line)
    put(h - 1, 0, " r/g/b/o LED · z buzzer · p beep · l láser · c calibrar · x limpiar · q salir ", curses.A_REVERSE)
    scr.refresh()


def pump(ard, s, seconds):
    end = time.time() + seconds
    while time.time() < end:
        for line in ard.lines(0.05):
            s.handle(line)


def calibrate(scr, ard, s):
    s.event("Calibrando: no tapes el haz…")
    draw(scr, s, ard)
    ard.send("l")
    pump(ard, s, 0.4)
    s.samples = []
    pump(ard, s, 0.6)
    off = sum(s.samples) / max(1, len(s.samples))
    ard.send("L")
    pump(ard, s, 0.4)
    s.samples = []
    pump(ard, s, 0.6)
    on = sum(s.samples) / max(1, len(s.samples))
    s.samples = None
    if abs(on - off) < 50:
        s.threshold = None
        s.event(f"Calibración FALLÓ: con láser {on:.0f}, sin láser {off:.0f}. El haz no llega a la fotorresistencia.")
    else:
        s.threshold = (int((on + off) / 2), on > off)
        s.beam_blocked = None
        s.event(f"Calibrado: con láser {on:.0f}, sin láser {off:.0f}, umbral {s.threshold[0]}")


def main(scr):
    curses.curs_set(0)
    scr.nodelay(True)
    curses.start_color()
    curses.use_default_colors()
    for i, c in enumerate([curses.COLOR_GREEN, curses.COLOR_RED, curses.COLOR_YELLOW,
                           curses.COLOR_WHITE, curses.COLOR_CYAN, curses.COLOR_BLACK], 1):
        curses.init_pair(i, c, -1)
    curses.init_pair(6, curses.COLOR_BLACK, curses.COLOR_GREEN)  # key seen

    ard = Arduino(PORT)
    s = State()
    s.event("Abriendo el puerto (el Arduino se reinicia, ~2 s)…")
    last_draw = 0
    while True:
        for line in ard.lines(0.03):
            s.handle(line)
        if s.buzzer is False and s.beep_until and time.time() >= s.beep_until:
            ard.send("z")
            s.beep_until = 0
        ch = scr.getch()
        if ch != -1:
            k = chr(ch) if 0 <= ch < 256 else ""
            if k == "q":
                ard.send("0zl")
                break
            elif k in "rgbo" and k:
                ard.send({"r": "R", "g": "G", "b": "B", "o": "0"}[k])
                s.led = {"r": "rojo", "g": "verde", "b": "azul", "o": "off"}[k]
            elif k == "z":
                s.buzzer = not s.buzzer
                ard.send("Z" if s.buzzer else "z")
            elif k == "p":
                ard.send("Z")
                s.beep_until = time.time() + 0.2
            elif k == "l":
                ard.send("l" if s.laser else "L")
            elif k == "c":
                calibrate(scr, ard, s)
            elif k == "x":
                s.reed_changes = s.shock_total = s.beam_breaks = 0
                s.keys_seen.clear()
                s.keys_typed = ""
                s.ir.clear()
                s.log.clear()
                s.ldr_min = s.ldr_max = s.ldr
        if time.time() - last_draw > 0.1:
            draw(scr, s, ard)
            last_draw = time.time()


if __name__ == "__main__":
    try:
        curses.wrapper(main)
    except FileNotFoundError:
        sys.exit(f"No se encontró {PORT}. ¿Está conectado el Arduino?")
    except PermissionError:
        sys.exit(f"Sin permiso para abrir {PORT}. Agregá tu usuario al grupo del puerto (uucp o dialout).")
