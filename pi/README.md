# Raspberry Pi Setup: Network Layer

The Raspberry Pi is the gateway between the Arduino and the network. It runs **Node-RED**, which:

1. reads the Arduino's messages over USB serial;
2. stores every event in a log file;
3. pushes events live to the web dashboard over **WebSocket**;
4. sends phone alerts over **HTTPS** to the Telegram Bot API and measures how long they take;
5. receives **ARM / DISARM** commands from the dashboard over a **REST API** and forwards them to the Arduino.

## Files

| File | What it is |
|---|---|
| `flows.json` | Node-RED flow |
| `web/` | Dashboard, sign-in page, icons and fonts |
| `security/alarm-auth.js` | Login, sessions and request checks, called by Node-RED |
| `security/set-password.js` | Sets the dashboard password |
| `security/set-telegram.js` | Connects the Telegram bot |
| `security/setup-lib.js` | Helpers for the tool above |
| `deploy/install.sh` | Installs or updates everything on the Pi |
| `deploy/settings.js`, `Caddyfile`, `environment.example` | Node-RED, Caddy and private settings |
| `deploy/alarm-simulator.service` | Runs the fake Arduino as a service |
| `tests/check.js` | End-to-end check of a running dashboard |
| `tools/arduino_simulator.py` | Fake Arduino for testing without the hardware |

## Network Architecture

```
 Arduino UNO ──USB serial (9600 8N1)──► Raspberry Pi 4
                                          │  Node-RED   127.0.0.1:1880  (not reachable from outside)
                                          │  Caddy      127.0.0.1:8080  (forwards only the paths below)
                                          │  Tailscale  HTTPS 443, private network only
                ┌─────────────────────────┼──────────────────────────┐
                ▼                         ▼                          ▼
   iPhone / laptop: /alarm        WebSocket /ws/alarm        HTTPS POST → api.telegram.org
   GET /api/state, POST /api/cmd  (live events, push)        (phone alert + delay measurement)
```

| Endpoint | Method | Sign-in | Purpose |
|---|---|---|---|
| `/alarm/login` | GET, POST | no | Sign-in page |
| `/alarm/assets/...` | GET | no | Styles, scripts, icons and fonts |
| `/alarm` | GET | yes | Dashboard |
| `/alarm/logout` | POST | yes | Ends the session and its live connection |
| `/api/state` | GET | yes | Current state, last 100 events and delay statistics |
| `/api/cmd` | POST | yes | Body `{"command": "ARM"}`, `"DISARM"` or `"STATUS"`; forwarded to the Arduino as `CMD:...` |
| `/ws/alarm` | WebSocket | yes | Pushes `{"kind": "event", ...}` and `{"kind": "latency", ...}` to every open dashboard |

## Security

- **Password.** Stored only as a salted scrypt hash in `~/alarm/password.hash`.
- **Sessions.** Random token in a `Secure`, `HttpOnly` cookie, valid for 24 hours or until Node-RED restarts.
- **Guessing.** 5 failed attempts per device in 15 minutes block sign-in, with a limit across all devices.
- **Other websites.** Commands, sign-ins and live connections must come from an address in `ALARM_ORIGINS`.
- **Node-RED editor.** It can run any code on the Pi, so it is only reachable through an SSH tunnel.
- **Lost Arduino.** The Pi asks for the state every 15 s. After 40 s of silence it logs and sends an alert, shows *Offline* and refuses commands.

---

## 1. Install the software

On the Pi, run the official Node-RED installer (it takes a few minutes; Node 22 or later is needed), then Caddy and the serial port node:

```bash
bash <(curl -sL https://github.com/node-red/linux-installers/releases/latest/download/install-update-nodered-deb)
sudo apt install caddy
cd ~/.node-red && npm install node-red-node-serialport
```

Install Tailscale from <https://tailscale.com/download/linux>, then sign the Pi in with `sudo tailscale up`.

## 2. Install the alarm

Copy this `pi` folder to the Pi and run one of these from inside it:

```bash
bash deploy/install.sh simulator   # no Arduino connected yet
bash deploy/install.sh arduino     # real board on USB
```

Run it again after any change. It keeps the password, the logs and the private settings, and saves a dated copy of the previous Node-RED and Caddy settings.

## 3. Set the password

```bash
node ~/alarm/security/set-password.js ~/alarm/password.hash
```

## 4. Publish it on Tailscale

```bash
sudo tailscale serve --bg 8080
tailscale serve status             # shows the https:// address
```

Put that address, without a final slash, in `ALARM_ORIGINS` in `~/.node-red/environment`, then run `sudo systemctl restart nodered`.

## 5. Connect the Telegram bot

1. In Telegram, open a chat with **@BotFather**, send `/newbot` and follow the steps. It gives you a **token**.
2. On the Pi, run:

```bash
node ~/alarm/security/set-telegram.js ~/.node-red/environment && sudo systemctl restart nodered
```

3. Paste the token (it does not show), then send your bot any message from your phone and confirm the chat. For a group, add the bot to it first.

Failed alerts are retried three times. The dashboard shows whether Telegram is connected and whether the last alert arrived.

> Keep the token private. Do not put it in the slides or commit it to a public repository.

### Messages

Every alarm, warning, and armed or disarmed change is sent, and says whether it came from the dashboard or from the device (keypad or remote).

## 6. Connect the Arduino

1. Upload `arduino/anti_theft_alarm/anti_theft_alarm.ino` to the Arduino from a laptop.
2. Plug the Arduino into any USB port on the Pi.
3. Run `bash deploy/install.sh arduino`. It finds the board and stops the simulator.

## 7. Open the dashboard on an iPhone

1. Install **Tailscale** from the App Store and sign in to the same network.
2. Open `https://<pi-name>.<your-network>.ts.net/alarm` in Safari and sign in.
3. Tap **Share → Add to Home Screen** to use it like an app.

## 8. Open the Node-RED editor

From a laptop, run `ssh -L 1880:127.0.0.1:1880 <user>@<pi>` and open `http://localhost:1880/editor/`. The dashboard flow is replaced the next time `install.sh` runs, so export any change you want to keep to `flows.json`.

---

## Moving to another Wi-Fi

The Pi needs internet for the dashboard and Telegram. Connect to it by cable or over the current network, run `bash ~/alarm-setup/pi/deploy/wifi.sh`, and choose the network. It tests the network, returns to the previous one, and writes the result to `~/alarm-setup/wifi-test.log`. The Pi remembers each one, so add your phone's hotspot as a backup. Wi-Fi with a username or a sign-in page needs a different setup.

## Testing with the Arduino

Keep the dashboard and Telegram open. Every change should show in both within about 2 seconds. Start disarmed, with the object and its magnet on the base.

| # | Do this | Expect |
|---|---|---|
| 1 | Look at the LED | Green. The dashboard says Disarmed and Live |
| 2 | Take the object off, then tap **Arm** | Long beep, no arming. "Arming refused: object not on its base" |
| 3 | Put the object back, point the laser at the photoresistor, tap **Arm** | Blinking blue LED, one beep per second, laser on. After 10 s: steady blue, Armed |
| 4 | Lift the object | Siren, blinking red LED, "Object removed from its base" |
| 5 | Tap **Stop alarm** | Silence, green LED, Disarmed |
| 6 | Arm again, tap the base firmly | "Impact detected on the base" |
| 7 | Stop, arm again, pass a hand through the beam | "Laser tripwire crossed" |
| 8 | Stop, block the beam, arm | After 10 s: "Arming refused: laser beam not detected" |
| 9 | Type the PIN and `#` on the keypad | Arms. The same again disarms. Messages say "at the device" |
| 10 | Type a wrong PIN and `#` three times | Three quick beeps for each wrong PIN, two long beeps the third time, then the siren, even while disarmed. "3 wrong PINs", and the keypad shakes in the drawing. Only the dashboard can stop it |
| 11 | While the siren sounds, type the PIN and `#` | The siren pauses for a beep at each key, then stops |
| 12 | While armed, press the disarm button of the IR remote | Disarms. If not, read the button's code in Activity and set `IR_DISARM_ADDRESS` and `IR_DISARM_COMMAND` in the sketch |
| 13 | Unplug the Arduino, wait 45 s, plug it back in | "Arduino stopped answering: alarm offline", then it recovers |

## Testing without the Arduino

In simulator mode, a fake Arduino speaks the same protocol as the real firmware, with a 3-second exit delay instead of 10. Send it events from the Pi:

```bash
echo reed > ~/alarm/simulator.in
```

The events are `pin` (arm/disarm), `reed`, `shock`, `laser`, `fail`, `ir`, `noobj`, `align` and `reset`.

To check the whole system, including access control:

```bash
read -rs ALARM_PASSWORD && export ALARM_PASSWORD
node tests/check.js https://<pi-name>.<your-network>.ts.net --commands
```

## Measuring the Alert Delay

For each alert, Node-RED records the time between:

- **t₁:** the moment the Pi receives the line from the Arduino, and
- **t₂:** the moment the Telegram API answers `200 OK` to the HTTPS request.

The dashboard shows the last, average, min and max values. Every measurement is also appended to `latency.csv` (`timestamp,event,delay_ms`), ready to plot for the final slides. To compare networks, repeat the test over Ethernet and over Wi-Fi.

> The measurement covers Pi → Telegram servers. The final hop from Telegram to the phone is not included, because the phone does not report back when it receives the message.

## Important Notes

- **Do not close and reopen the serial port while the system is armed.** Every time the port is opened, the Arduino restarts and comes back **disarmed**. Node-RED keeps the port open all the time, but a **full Deploy** restarts it. Use **Deploy → Modified Nodes** while the system is armed. When the Arduino restarts, the Pi logs and sends the alert *"Arduino restarted (system is now disarmed)"*.
- **You cannot upload a new sketch from the Pi while Node-RED has the port open.** Upload from a laptop, or disable the serial node first.
- **Physical access still matters.** Someone who can reach the Pi can cut its power. Change the keypad PIN (`PIN_CODE` in the sketch) before the demo.

## Troubleshooting

| Problem | Fix |
|---|---|
| Dashboard shows "Offline" | Check the USB cable and `ls /dev/serial/by-id/`, then run `install.sh arduino` again |
| `/alarm` shows "Dashboard file not found" | `DASHBOARD_FILE` in `~/.node-red/environment` is wrong |
| No Telegram messages | Check the token and chat ID; look at the warnings with `journalctl -u nodered` |
| "Request blocked: unknown origin" | `ALARM_ORIGINS` does not match the address in the browser |
| Forgotten password, or blocked after wrong attempts | Set a new password (step 3) or run `sudo systemctl restart nodered` |
| Dashboard shows "No connection" | Node-RED stopped or the Pi left the network; check `sudo systemctl status nodered` |
| Calibration values / IR codes | They appear in the Node-RED debug panel as **Arduino debug (INFO)** messages |
