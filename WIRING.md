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
| D5 | Active buzzer (S) | Output | |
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
| S | D5 |
| middle (if present) | 5V rail |
| - | GND rail |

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
