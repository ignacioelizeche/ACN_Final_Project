# Project Proposal: IoT Anti-Theft Alarm System

*Advanced Computer Networks · IoT Hands-on Project (Option 03: Anti-theft alarm, extended)*

## 1. Overview

This project builds a networked anti-theft alarm that protects a valuable object with three independent layers of detection: object removal, physical tampering, and perimeter intrusion. An Arduino Uno reads the sensors and runs the local alarm. A Raspberry Pi 4 works as the network gateway: it receives events from the Arduino over USB, stores them in an event log, shows the system state on a web dashboard, and sends phone alerts. Authorized users can arm and disarm the system locally with a keypad or IR remote, or remotely from the dashboard.

## 2. Objectives

- Detect when the protected object is removed, tampered with, or approached.
- Send every security event from the Arduino through the Raspberry Pi and over the network to a dashboard and a phone alert.
- Keep a timestamped log of all events.
- Allow the system to be armed and disarmed both locally and remotely.
- Measure the end-to-end alert delay, from the moment a sensor triggers to the moment the phone receives the notification.

## 3. System Architecture

```
[Sensors] ──► [Arduino UNO] ──USB Serial──► [Raspberry Pi 4] ──LAN / Wi-Fi──► [Web Dashboard + Telegram alert]
  Local layer (wired)                         Network layer
```

| Layer | Device | Responsibilities |
|---|---|---|
| Local | Arduino UNO | Reading the sensors, handling the keypad and IR, running the alarm state machine, controlling the LED and buzzer |
| Network | Raspberry Pi 4 | Serial communication, event logging, dashboard, alerts, remote commands |

## 4. Components

| Function | Component | Source | Role |
|---|---|---|---|
| Object removal | Mini Reed Switch (HW-497) + magnet | Kit | A magnet under the object keeps the switch closed; lifting the object opens the circuit |
| Tampering | Shock Sensor | Kit | Detects vibration or impacts on the base |
| Perimeter | Laser Emitter + Photoresistor | Kit | Laser tripwire; the alarm triggers when the beam is interrupted |
| Local auth. | 4x3 Keypad (0–9, `*`, `#`) | Extra | PIN entry to arm and disarm |
| Local auth. (alt.) | IR Receiver + remote | Kit | Wireless disarming within the room |
| Visual feedback | RGB LED | Kit | Shows the system state |
| Audible alarm | Active Buzzer | Kit | Siren and confirmation beeps |
| Controller | Arduino UNO | Arduino set | Real-time hardware control |
| Gateway | Raspberry Pi 4 | Pi set | Networking, storage, user interface |

## 5. Keypad Controls

| Key | Function |
|---|---|
| `0`–`9` | Enter PIN digits |
| `#` | Confirm the entered PIN (arms or disarms the system) |
| `*` | Clear the current input |

## 6. System States

| State | RGB LED | Buzzer | Description |
|---|---|---|---|
| **Disarmed** | Green | Off | The system is idle |
| **Arming** | Blinking blue | Slow beep | Exit delay before monitoring starts |
| **Armed** | Solid blue | Off | The sensors are being monitored |
| **Alarm** | Flashing red | Continuous siren | A sensor was triggered |
| **Lockout** | Flashing red | Siren continues | Locked after three wrong PIN attempts |

## 7. Operation

1. The user places the object on its base and arms the system with the keypad (PIN + `#`) or from the dashboard.
2. A 10-second exit delay gives the user time to leave the area.
3. While armed, the Arduino monitors the reed switch, the shock sensor and the laser tripwire.
4. When a sensor triggers, the Arduino activates the local alarm and sends the event to the Pi (for example `ALARM:REED`).
5. The Pi records the event with a timestamp, updates the dashboard, and sends a Telegram alert that says which sensor was triggered.
6. The alarm can be turned off in three ways: with the correct PIN, with the authorized IR code, or with the disarm button on the dashboard.
7. After three wrong PIN attempts, the siren starts in any state, the keypad and the remote lock until someone uses the dashboard, and the Pi sends an `AUTH:LOCKOUT` alert.

## 8. Communication Protocol (Arduino ↔ Raspberry Pi)

Text messages over USB serial at 9600 baud:

| Direction | Message | Meaning |
|---|---|---|
| Arduino → Pi | `STATE:DISARMED` / `STATE:ARMING` / `STATE:ARMED` / `STATE:ALARM` | Current state; sent on every change and in reply to `CMD:STATUS` |
| Arduino → Pi | `ALARM:REED` / `ALARM:SHOCK` / `ALARM:LASER` / `ALARM:PIN` | Intrusion detected and which sensor detected it, or three wrong PINs (sent just before `STATE:ALARM`) |
| Arduino → Pi | `AUTH:FAIL` / `AUTH:LOCKOUT` | Failed PIN attempt / keypad locked after the third failure |
| Arduino → Pi | `ERR:NO_OBJECT` / `ERR:LASER_ALIGN` | Arming refused: the object is not on its base / the laser beam does not reach the sensor |
| Arduino → Pi | `INFO:...` | Debug information (laser calibration values, IR codes); the Pi can ignore it |
| Pi → Arduino | `CMD:ARM` / `CMD:DISARM` / `CMD:STATUS` | Remote command from the dashboard / request the current state |
| Pi → Arduino | `CMD:KEYTEST` | Keypad wiring test: prints the pins that each key connects |

## 9. Network Layer (Raspberry Pi)

- **Node-RED** reads the serial port, routes events, and serves the web dashboard (current state, event log, arm/disarm buttons).
- **REST API** over HTTP: `GET /api/state` returns the current state and recent events; `POST /api/cmd` sends `ARM`, `DISARM` or `STATUS` to the Arduino.
- **WebSocket** (`/ws/alarm`) pushes every event to all open dashboards in real time, without page reloads.
- **Event log** stored as a JSON Lines file on the Pi, with a timestamp, the event type and the sensor that triggered it. It is reloaded when Node-RED restarts.
- **Phone alerts** sent over HTTPS to the Telegram Bot API.
- **Alert delay measurement:** each event is timestamped when the Pi receives it and again when the Telegram API confirms delivery. The results are shown on the dashboard and saved to a CSV file for the final slides.

## 10. Team Roles

| Role | Responsibility in this project |
|---|---|
| 1 · Hardware | Wiring the sensors, keypad, RGB LED and buzzer; aligning the laser |
| 2 · Arduino code | State machine, PIN logic, IR decoding, serial messages |
| 3 · Pi & network | Pi setup, serial reader, Node-RED flows, Telegram integration |
| 4 · Dashboard & slides | Dashboard UI, event log view, delay measurements, final presentation |

## 11. Development Phases

| Phase | Description | Milestone |
|---|---|---|
| 1 · Circuit + Arduino | Wire the sensors, keypad, RGB LED and buzzer. Write the Arduino code for the state machine, PIN logic and IR decoding. | All sensors are read correctly; the local alarm and keypad work |
| 2 · Arduino → Pi | Connect the Arduino to the Raspberry Pi over USB and set up the serial communication protocol. | The Pi receives and logs the events from the Arduino |
| 3 · Pi → Network → Dashboard | Build the Node-RED flows, the web dashboard and the Telegram alerts, and add remote arm/disarm. | Dashboard, alerts and remote control work over the network; alert delay measured |
| 4 · Testing & Demo | Test every detection scenario from start to finish, calibrate the laser threshold and the shock sensitivity, and prepare the slides. | Demo rehearsed and presentation ready |

## 12. Final Deliverables

- **Live demo:** lifting the object, hitting the base and crossing the laser each trigger the alarm, and the event shows up on the dashboard and as a phone alert. The system is then disarmed remotely.
- **Slides** covering the development phases: what was built, the problems the team ran into, and how they were solved.

## 13. Safety Considerations

- The laser must be aimed at the photoresistor at table height, never at anyone's eyes.
- Every LED gets a 220 Ω resistor, unless the module already includes one.
- Power is disconnected before changing any wiring.

## 14. Possible Extensions

- Use the MQTT protocol (Mosquitto broker) between the Pi and the dashboard.
- Add the Pi Camera to take a photo when the alarm goes off and attach it to the alert.
