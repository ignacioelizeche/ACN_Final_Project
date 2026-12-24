# Wiring Guide: IoT Anti-Theft Alarm System

This guide lists every physical connection in the project: sensors → Arduino UNO → Raspberry Pi 4 → network.

> **Golden rules**
> - Unplug the USB cable before changing any wiring.
> - All sensors connect to the **Arduino**, never to the Raspberry Pi GPIO (the Pi works at 3.3 V; the modules output 5 V).
> - Never point the laser at anyone's eyes.
> - Every LED line gets a **220 Ω resistor**.

---

## 1. Overview

```
                         ┌───────────────────────┐
  Reed switch ──────────►│ D2                    │
  Shock sensor ─────────►│ D3                    │
  IR receiver ──────────►│ D4                    │
  Photoresistor ────────►│ A0                    │
  Keypad (7 wires) ─────►│ D7 D8 D11 D12 A1-A3   │      USB A–B cable       ┌──────────────┐   LAN / Wi-Fi   ┌────────────────┐
                         │      ARDUINO UNO      │ ═══════════════════════► │ RASPBERRY PI │ ──────────────► │ Dashboard +    │
  Buzzer ◄──────────────│ D5                    │   (power + serial data)  │      4       │                 │ phone alerts   │
  RGB LED ◄─────────────│ D9 D10 D6             │                          └──────────────┘                 └────────────────┘
  Laser ◄───────────────│ D13                   │                                 ▲
                         │ 5V ──► breadboard (+) │                                 │
                         │ GND ─► breadboard (–) │                          USB-C power adapter
                         └───────────────────────┘
```

---

## 2. Arduino Pin Map (summary)

| Arduino pin | Connected to | Direction | Notes |
|---|---|---|---|
| D0, D1 | — | — | **Do not use.** Reserved for the USB serial link to the Pi |
| D2 | Mini reed switch (S) | Input | Interrupt-capable pin |
| D3 | Shock sensor (S) | Input | Interrupt-capable pin; the shock pulses are very short |
| D4 | IR receiver (S) | Input | |
| D5 | Active buzzer (+) | Output | |
| D6 | RGB LED – Blue | Output (PWM) | Through a 220 Ω resistor |
| D7 | Keypad Row 1 | Input/Output | |
| D8 | Keypad Row 2 | Input/Output | |
| D9 | RGB LED – Red | Output (PWM) | Through a 220 Ω resistor |
| D10 | RGB LED – Green | Output (PWM) | Through a 220 Ω resistor |
| D11 | Keypad Row 3 | Input/Output | |
| D12 | Keypad Row 4 | Input/Output | |
| D13 | Laser emitter (S) | Output | The on-board LED also lights up when the laser is on |
| A0 | Photoresistor (S) | Analog input | |
| A1 | Keypad Column 1 | Input/Output | Used as a digital pin |
| A2 | Keypad Column 2 | Input/Output | Used as a digital pin |
| A3 | Keypad Column 3 | Input/Output | Used as a digital pin |
| A4, A5 | — | — | Free. Reserved for an I2C LCD if one is added later |
| 5V | Breadboard + rail | Power | Feeds all modules |
| GND | Breadboard – rail | Ground | Common ground for all modules |

**Why this layout?**
- The IRremote library uses Timer2, which disables PWM on pins 3 and 11. Because of that, the RGB LED uses pins 6, 9 and 10.
- `tone()` also uses Timer2, so it conflicts with IRremote. This is why the project uses the **active buzzer**, which only needs HIGH/LOW, instead of the passive one.

---

## 3. Breadboard Power Rails

1. Arduino **5V** → breadboard **+ (red)** rail.
2. Arduino **GND** → breadboard **– (blue)** rail.
3. Every module's power pin goes to the + rail and every ground pin goes to the – rail.

Most kit modules have three pins:

| Label on the module | Meaning | Goes to |
|---|---|---|
| `S` | Signal | The Arduino pin in the table above |
| middle pin (often unlabeled or `+`) | VCC | + rail (5V) |
| `-` | Ground | – rail (GND) |

> The module labels vary between kit versions. Always read what is printed on the board.

### 3.1 Breadboard Layout (columns A–J, 64 rows)

**How the breadboard works:** in each half, the 5 holes of a row are connected (A–E of row 5 are one node; F–J of row 5 are another). The center gap separates both halves. The side rails (+ and –) run along the whole board.

**Idea of the layout:** each module gets a **slot** of 3 rows on the left half. The module pins go in **column C**, one pin per row. From the same rows, column **A** goes to the power rails and column **E** goes to the Arduino. Modules that must sit far away (reed, shock, laser, photoresistor) are not plugged in directly: connect their pins to column C of their slot with **male–female jumper wires**.

**Standard slot** (rows N, N+1, N+2):

```
          – +   A     B     C        D     E
row N     │ │   ·     ·     S        ·     ●───────► Arduino pin
row N+1   │ ●───●     ·     middle   ·     ·
row N+2   ●─┼───●     ·     –        ·     ·
```

- **C, row N:** module `S` pin → jumper from **E, row N** to the Arduino pin.
- **C, row N+1:** module middle pin (VCC) → jumper from **A, row N+1** to the **+ rail**.
- **C, row N+2:** module `-` pin → jumper from **A, row N+2** to the **– rail**.

> If your module has the pins in a different order (for example `-` first), plug it in the same way and move the jumpers so each label still ends up at the right place: S → Arduino, middle → +, – → –.

**Full layout**

| Rows | Module | Mounted | Column C pins (by row) | Jumpers |
|---|---|---|---|---|
| — | Arduino power | — | — | Arduino **5V → + rail**, Arduino **GND → – rail** |
| 3–5 | Mini reed switch | Remote (under the base) | 3: S · 4: middle · 5: – | E3 → **D2** · A4 → + · A5 → – |
| 8–10 | Shock sensor | Remote (on the base) | 8: S · 9: middle · 10: – | E8 → **D3** · A9 → + · A10 → – |
| 13–15 | IR receiver | Directly on the board | 13: S · 14: middle · 15: – | E13 → **D4** · A14 → + · A15 → – |
| 18–20 | Active buzzer (HW-512) | Directly on the board | 18: + · 19: middle (NC) · 20: – | E18 → **D5** · A20 → – (row 19 **not connected**) |
| 23–26 | RGB LED | Directly on the board | 23: R · 24: G · 25: B · 26: – | See below |
| 29–31 | Laser emitter | Remote (one side of the area) | 29: S · 30: middle (NC) · 31: – | E29 → **D13** · A31 → – (row 30 not connected) |
| 34–36 | Photoresistor | Remote (other side, facing the laser) | 34: S · 35: middle · 36: – | E34 → **A0** · A35 → + · A36 → – |
| 40–46 | Keypad (7 wires) | Next to the board | 40–46: keypad pins 1–7 | E40 → **D7** · E41 → **D8** · E42 → **D11** · E43 → **D12** · E44 → **A1** · E45 → **A2** · E46 → **A3** |

**RGB LED (rows 23–26):** the 220 Ω resistors cross the center gap.

| Color | Resistor | Jumper to Arduino |
|---|---|---|
| R (row 23) | E23 ↔ F23 | J23 → **D9** |
| G (row 24) | E24 ↔ F24 | J24 → **D10** |
| B (row 25) | E25 ↔ F25 | J25 → **D6** |
| – (row 26) | — | A26 → – rail |

> If your RGB module already has resistors soldered on the board (look for three small SMD parts), skip the resistors and run the jumpers directly from E23, E24 and E25 to D9, D10 and D6.

**Keypad (rows 40–46):** plug the keypad connector into a 7-pin male header (or 7 male–male jumpers) in column C, rows 40–46, in the order you identified with the multimeter (section 4.8): rows R1–R4 first, then columns C1–C3.

**Check the rails before using them:** on many long breadboards (64 rows), the rails are **split in the middle** (around row 32). Test continuity between the top and bottom of each rail with a multimeter. If they are split, bridge them with two short jumpers (+ to + and – to –) across the break.

**Remote modules:** the laser and the photoresistor go on opposite sides of the protected area, so they need long wires. If one male–female jumper is not long enough, extend it with a male–male jumper through a free row on the breadboard (for example, rows 50–60).

---

## 4. Connections per Module

### 4.1 Mini Reed Switch (HW-497 / KY-021) + Magnet (object removal)

> The 4-pin Reed Switch module (HW-484) is not used: the glass tube of the reed on our board is broken.

| Module pin | Connect to |
|---|---|
| S | D2 |
| middle | 5V rail |
| - | GND rail |

**Placement:** tape the magnet under the protected object. Mount the reed switch under the surface of the base, directly below the magnet, no more than about 1 cm away. The reed responds best when the magnet lies **parallel to the glass tube**.

**Handle it with care:** the glass tube is fragile. Do not bend its legs and do not press on it when mounting it. Fix the board with tape or hot glue on the board itself, not on the tube.

**Backup if this one also fails: Hall Magnetic Sensor (KY-003).** It works with the same magnet and has no glass parts, so it is more robust. It connects exactly the same way (S → D2, middle → 5V, - → GND), and the code does not change. It only detects **one pole** of the magnet: if it does not react, flip the magnet over.

### 4.2 Shock Sensor (tampering)

| Module pin | Connect to |
|---|---|
| S | D3 |
| middle | 5V rail |
| - | GND rail |

**Placement:** fix it firmly to the base (with tape or hot glue) so that it picks up hits and vibrations.
**Note:** the output pulse lasts only milliseconds. Read it with an interrupt (`attachInterrupt`) instead of `digitalRead` in the loop.

### 4.3 Laser Emitter (tripwire, transmitter side)

| Module pin | Connect to |
|---|---|
| S | D13 |
| - | GND rail |
| middle | Not connected |

Driving the laser from D13 lets the code turn it on only while the system is armed.

### 4.4 Photoresistor (tripwire, receiver side)

| Module pin | Connect to |
|---|---|
| S | A0 |
| middle | 5V rail |
| - | GND rail |

**Placement:** put the laser and the photoresistor on opposite sides of the protected area, at the same height, with the beam hitting the sensor directly.
**Tip:** cover the photoresistor with a small paper or straw tube pointing at the laser. This blocks room light and makes the detection much more reliable.
**Calibration:** print `analogRead(A0)` to the Serial Monitor with the beam on the sensor and with the beam blocked. Use a threshold between the two values.

### 4.5 IR Receiver (remote disarm)

| Module pin | Connect to |
|---|---|
| S | D4 |
| middle | 5V rail |
| - | GND rail |

The receiver must face the area where the remote will be used. Read the code of the chosen remote button with the IRremote example sketch, then save it in the code as the authorized disarm code.

### 4.6 Active Buzzer

| Module pin | Connect to |
|---|---|
| + | D5 (this is the signal pin) |
| middle | **Not connected** |
| - | GND rail |

> ⚠️ **Do not connect the middle pin to 5V.** On many HW-512 boards the middle pin is tied to `+`, so feeding it 5V makes the buzzer sound all the time, regardless of what the Arduino does.

**How to tell the active buzzer apart:** connect it straight to 5V and GND. If it beeps on its own, it is the active one. Usually it also has a sticker on top or a sealed back.

### 4.7 RGB LED

| Module pin | Connect to |
|---|---|
| R | 220 Ω → D9 |
| G | 220 Ω → D10 |
| B | 220 Ω → D6 |
| - | GND rail |

Put the resistor between the Arduino pin and the module pin. If the colors behave inverted (the LED is on with `LOW` and off with `HIGH`), the module is common-anode. In that case connect the common pin to **5V** instead of GND and invert the logic in the code.

### 4.8 4x3 Keypad (0–9, `*`, `#`)

The keypad has 7 wires: 4 rows and 3 columns.

**As built:** the connector is plugged in the other way round, so row 1 is on A3, row 2 on A2, row 3 on A1, row 4 on D12, and columns 1–3 are on D11, D8 and D7. The sketch uses this order. If you turn the connector to match the table below, change `rowPins` and `colPins` to `{7, 8, 11, 12}` and `{A1, A2, A3}`.

| Keypad pin | Function | Connect to |
|---|---|---|
| 1 | Row 1 (`1 2 3`) | D7 |
| 2 | Row 2 (`4 5 6`) | D8 |
| 3 | Row 3 (`7 8 9`) | D11 |
| 4 | Row 4 (`* 0 #`) | D12 |
| 5 | Column 1 (`1 4 7 *`) | A1 |
| 6 | Column 2 (`2 5 8 0`) | A2 |
| 7 | Column 3 (`3 6 9 #`) | A3 |

> ⚠️ **Check the pin order of your keypad before wiring.** The order above (rows first, then columns) is the most common one, but some keypads use a different order. To check it, set a multimeter to continuity mode, hold down a key (for example `5`), and find the two pins that beep. Those are that key's row and column. Repeat with a few keys until all 7 pins are identified.

No resistors are needed. The Keypad library turns on the internal pull-ups.

> **Our build: the keypad connector is plugged in reversed.** On the team's breadboard the 7 wires ended up in the opposite order: R1→A3, R2→A2, R3→A1, R4→D12, C1→D11, C2→D8, C3→D7 (symptom: pressing 1 read as 9, and `* 0 #` did nothing). Instead of rewiring, every sketch maps the pins in code: `rowPins = {A3, A2, A1, 12}` and `colPins = {11, 8, 7}`. **If you ever flip the connector to match the table above, change those two lines back to `{7, 8, 11, 12}` and `{A1, A2, A3}` in all sketches.**

---

## 5. Arduino ↔ Raspberry Pi

| Connection | Cable | Details |
|---|---|---|
| Arduino USB-B port → Pi USB-A port | USB A–B cable (from the Arduino set) | Carries **power** to the Arduino **and** the **serial data**. Any of the Pi's 4 USB ports works |
| Pi power | Official USB-C adapter | Do not power the Pi from a laptop |
| Pi → network | LAN cable **or** Wi-Fi | Use Ethernet in the lab if possible; it is more stable for the demo |
| Pi → screen (setup only) | Micro-HDMI cable | Only needed for the first setup; after that use SSH or the Node-RED web interface |

**Notes:**
- On the Pi, the Arduino appears as `/dev/ttyACM0` (check it with `ls /dev/ttyACM*`).
- Both sides must use the same speed: **9600 baud**.
- Opening the serial port from the Pi **resets the Arduino**. This is normal; the Arduino takes about 2 seconds to start.
- While Node-RED is using the serial port, you cannot upload a new sketch to the Arduino from the Pi. Stop the flow first, or upload the sketch from a laptop.
- No extra wires are needed between the Pi GPIO and the Arduino. The USB cable does everything.

---

## 6. Power Budget

The Arduino gets all its power from the Pi's USB port (up to about 500 mA available).

| Module | Approx. current |
|---|---|
| Arduino UNO | ~50 mA |
| Laser | ~30 mA |
| Active buzzer | ~30 mA |
| RGB LED (one color at a time) | ~15 mA |
| Sensors (reed, shock, IR, photoresistor) | < 20 mA total |
| **Total** | **~150 mA**, well within the limit |

---

## 7. Assembly and Test Order

Connect and test **one module at a time**. Upload a small test sketch that prints the readings to the Serial Monitor before moving on to the next module.

| # | Module | Test |
|---|---|---|
| 1 | Power rails | Measure 5V between the + and – rails with a multimeter |
| 2 | RGB LED | Cycle red → green → blue |
| 3 | Buzzer | Beep for 200 ms |
| 4 | Reed switch | Print HIGH/LOW while moving the magnet closer and farther |
| 5 | Shock sensor | Print a message each time the base is tapped |
| 6 | Laser + photoresistor | Print `analogRead(A0)` with the beam on and blocked; write down both values |
| 7 | Keypad | Print each key that is pressed |
| 8 | IR receiver | Print the code of each button pressed on the remote |
| 9 | Arduino → Pi | On the Pi, run `cat /dev/ttyACM0` (or use a Node-RED serial node) and check that the messages arrive |
| 10 | Full system | Upload the final sketch and test every alarm scenario |

---

## 8. Required Arduino Libraries

Install them from **Arduino IDE → Library Manager**:

| Library | Used for |
|---|---|
| `Keypad` (by Mark Stanley, Alexander Brevig) | Reading the 4x3 keypad |
| `IRremote` (by shirriff, z3t0, ArminJo) | Decoding the IR remote |

---

## 9. Troubleshooting

| Problem | Likely cause |
|---|---|
| A module does nothing | Missing GND, or VCC and GND are swapped. Check the labels |
| The keypad prints the wrong keys | The row and column wires are in the wrong order. See section 4.8 |
| The laser alarm triggers by itself | Ambient light is reaching the photoresistor, or the threshold is wrong. Add the tube and recalibrate |
| The shock alarm triggers all the time | The sensor is too sensitive or loosely mounted. Fix it firmly or add a debounce time in the code |
| The RGB LED shows the wrong colors | A color wire is on the wrong pin, or the module is common-anode |
| The Pi does not see the Arduino | Try another USB cable or port; check with `ls /dev/ttyACM*` |
| The upload to the Arduino fails | The Pi (Node-RED) or the Serial Monitor has the port open. Close it first |
