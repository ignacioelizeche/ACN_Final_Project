#!/usr/bin/env python3
"""
Arduino simulator for the anti-theft alarm.

Creates a virtual serial port that speaks the same protocol as the real
firmware, so the Node-RED flow and the dashboard can be developed and
tested without the hardware. Linux / Raspberry Pi only (uses a pty).

Usage:
    python3 arduino_simulator.py
Then set the serial port of the "Arduino UNO" config node in Node-RED to
/tmp/ttyALARM and deploy. Type "help" in this terminal for the commands.
"""

import os
import pty
import sys
import threading
import time
import tty

LINK = "/tmp/ttyALARM"
EXIT_DELAY_S = 3  # Shorter than the real 10 s to make testing faster

HELP = """Commands:
  pin        enter the correct PIN (arms or disarms, like PIN + #)
  fail       enter a wrong PIN (3 in a row set off the alarm and lock the keypad and remote)
  reed       lift the object off its base
  shock      hit the base
  laser      cross the laser beam
  ir         press the authorized IR remote button
  noobj      try to arm without the object (ERR:NO_OBJECT)
  align      laser misaligned at the end of arming (ERR:LASER_ALIGN)
  reset      simulate an Arduino restart
  status     show the current state
  quit       exit"""

state = "DISARMED"
failed = 0
locked = False
lock = threading.RLock()
arm_timer = None
master_fd = None


def send(line):
    os.write(master_fd, (line + "\r\n").encode())
    print(f"  → Pi: {line}")


def set_state(new_state):
    global state
    state = new_state
    send(f"STATE:{state}")


def finish_arming(fail_alignment=False):
    with lock:
        if state != "ARMING":
            return
        send("INFO:LASER ambient=120 beam=" + ("135" if fail_alignment else "870"))
        if fail_alignment:
            send("ERR:LASER_ALIGN")
            set_state("DISARMED")
        else:
            set_state("ARMED")


def start_arming(fail_alignment=False):
    global arm_timer
    set_state("ARMING")
    arm_timer = threading.Timer(EXIT_DELAY_S, finish_arming, args=(fail_alignment,))
    arm_timer.daemon = True
    arm_timer.start()


def unlock():
    global failed, locked
    failed = 0
    if locked:
        locked = False
        send("INFO:LOCKOUT_END")


def disarm():
    global failed
    failed = 0
    if arm_timer:
        arm_timer.cancel()
    set_state("DISARMED")


def handle_command(cmd):
    with lock:
        print(f"  ← Pi: {cmd}")
        if cmd == "CMD:ARM":
            if state == "DISARMED":
                unlock()
                start_arming()
            else:
                send(f"STATE:{state}")
        elif cmd == "CMD:DISARM":
            unlock()
            disarm() if state != "DISARMED" else send(f"STATE:{state}")
        elif cmd == "CMD:STATUS":
            send(f"STATE:{state}")
        else:
            send("ERR:UNKNOWN_CMD")


def serial_reader():
    buf = b""
    while True:
        try:
            data = os.read(master_fd, 1024)
        except OSError:
            time.sleep(0.2)  # No one has the port open yet
            continue
        buf += data
        while b"\n" in buf:
            line, buf = buf.split(b"\n", 1)
            line = line.strip().decode(errors="replace")
            if line:
                handle_command(line)


def trigger(sensor):
    if state == "ARMED":
        send(f"ALARM:{sensor}")
        set_state("ALARM")
    else:
        print(f"  (ignored: sensors are only monitored while ARMED, state is {state})")


def handle_input(cmd):
    global failed, locked
    with lock:
        if locked and cmd in ("pin", "fail", "ir"):
            print("  (ignored: locked until a command arrives from the dashboard)")
        elif cmd == "pin":
            if state == "DISARMED":
                start_arming()
            else:
                disarm()
        elif cmd == "fail":
            failed += 1
            if failed >= 3:
                locked = True
                send("AUTH:LOCKOUT")
                if state != "ALARM":
                    if arm_timer:
                        arm_timer.cancel()
                    send("ALARM:PIN")
                    set_state("ALARM")
            else:
                send("AUTH:FAIL")
        elif cmd in ("reed", "shock", "laser"):
            trigger(cmd.upper())
        elif cmd == "ir":
            if state != "DISARMED":
                send("INFO:IR address=0x0 command=0x45")
                disarm()
        elif cmd == "noobj":
            send("ERR:NO_OBJECT")
        elif cmd == "align":
            if state == "DISARMED":
                start_arming(fail_alignment=True)
        elif cmd == "reset":
            if arm_timer:
                arm_timer.cancel()
            failed = 0
            locked = False
            send("INFO:READY")
            set_state("DISARMED")
        elif cmd == "status":
            print(f"  state = {state}")
        elif cmd in ("help", "?"):
            print(HELP)
        elif cmd:
            print("  unknown command, type 'help'")


def main():
    global master_fd
    master_fd, slave_fd = pty.openpty()
    tty.setraw(slave_fd)  # Pass bytes through unchanged, no echo
    if os.path.islink(LINK) or os.path.exists(LINK):
        os.remove(LINK)
    os.symlink(os.ttyname(slave_fd), LINK)

    print(f"Virtual Arduino ready on {LINK} (→ {os.ttyname(slave_fd)})")
    print("Set this path as the serial port in Node-RED, then deploy.")
    print("Type 'help' for the commands.\n")

    threading.Thread(target=serial_reader, daemon=True).start()
    try:
        for line in sys.stdin:
            cmd = line.strip().lower()
            if cmd in ("quit", "exit"):
                break
            handle_input(cmd)
    except KeyboardInterrupt:
        pass
    finally:
        if os.path.islink(LINK):
            os.remove(LINK)
        # slave_fd is kept open for the whole run so the port never disappears
        os.close(slave_fd)


if __name__ == "__main__":
    main()
