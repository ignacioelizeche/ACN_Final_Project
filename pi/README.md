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
| `flows.json` | Node-RED flow. Import it into Node-RED |
| `dashboard.html` | Web dashboard. Node-RED serves it at `/alarm` |
| `tools/arduino_simulator.py` | Fake Arduino for testing without the hardware |

## Network Architecture

```
 Arduino UNO ──USB serial (9600 8N1)──► Raspberry Pi 4 (Node-RED, port 1880)
                                          │
                ┌─────────────────────────┼──────────────────────────┐
                ▼                         ▼                          ▼
   Browser: GET /alarm            WebSocket /ws/alarm        HTTPS POST → api.telegram.org
            GET /api/state        (live events, push)        (phone alert + delay measurement)
            POST /api/cmd
```

| Endpoint | Method | Purpose |
|---|---|---|
| `/alarm` | GET | Dashboard web page |
| `/api/state` | GET | JSON with the current state, the last 100 events and the delay statistics |
| `/api/cmd` | POST | Body `{"command": "ARM"}`, `"DISARM"` or `"STATUS"`; forwarded to the Arduino as `CMD:...` |
| `/ws/alarm` | WebSocket | Pushes `{"kind": "event", ...}` and `{"kind": "latency", ...}` messages to every open dashboard |

---

## 1. Install Node-RED

On the Pi, open a terminal and run the official installer (it takes a few minutes):

```bash
bash <(curl -sL https://github.com/node-red/linux-installers/releases/latest/download/update-nodejs-and-nodered-deb)
```

Answer **yes** to the questions about installing for the Pi. Then make it start automatically on boot:

```bash
sudo systemctl enable nodered.service
sudo systemctl start nodered.service
```

## 2. Install the serial port node

```bash
cd ~/.node-red
npm install node-red-node-serialport
sudo systemctl restart nodered.service
```

Make sure your user can access the serial port (log out and back in afterwards):

```bash
sudo usermod -aG dialout $USER
```

## 3. Copy the dashboard to the Pi

```bash
mkdir -p ~/alarm
cp dashboard.html ~/alarm/
```

The event log (`events.log`) and the delay measurements (`latency.csv`) are created automatically in the same folder.

## 4. Import the flow

1. Find the Pi's IP address with `hostname -I`.
2. On any computer on the same network, open `http://<pi-ip>:1880` (the Node-RED editor).
3. Go to **Menu (☰) → Import**, select `flows.json`, and click **Import**.
4. **Double-click the "Anti-Theft Alarm" tab** and open **Environment Variables**:

| Variable | Value |
|---|---|
| `TELEGRAM_TOKEN` | Your bot's token (see step 5) |
| `TELEGRAM_CHAT_ID` | Your chat ID (see step 5) |
| `EVENT_LOG` | `/home/<user>/alarm/events.log` |
| `LATENCY_LOG` | `/home/<user>/alarm/latency.csv` |
| `DASHBOARD_FILE` | `/home/<user>/alarm/dashboard.html` |

   The default paths use the user `pi`. If your username is different (check it with `whoami`), change `pi` in the three paths.

5. Click **Deploy**.

## 5. Create the Telegram bot

1. In Telegram, open a chat with **@BotFather** and send `/newbot`. Follow the steps; at the end it gives you a **token** like `123456:ABC-DEF...`.
2. Open a chat with your new bot and send it any message (for example `hi`).
3. In a browser, open:
   `https://api.telegram.org/bot<TOKEN>/getUpdates`
   Look for `"chat":{"id": 123456789 ...}`. That number is your **chat ID**.
   For a group of teammates, add the bot to a group, send a message in the group, and use the group's ID (it starts with `-`).
4. Put both values in the flow's environment variables and deploy again.

> Keep the token private. Do not put it in the slides or commit it to a public repository.

## 6. Connect the Arduino

1. Upload `arduino/anti_theft_alarm/anti_theft_alarm.ino` to the Arduino from a laptop.
2. Plug the Arduino into any USB port on the Pi.
3. Check that it appears: `ls /dev/ttyACM*` should show `/dev/ttyACM0`. If it shows another name, double-click the **Arduino (USB serial)** node in Node-RED and edit the serial port.
4. Under the serial nodes, Node-RED should show **connected**.

## 7. Open the dashboard

From any device on the same network (laptop or phone):

```
http://<pi-ip>:1880/alarm
```

The dot in the top-right corner turns green (**Live**) when the WebSocket is connected.

---

## Testing without the Arduino

`tools/arduino_simulator.py` creates a virtual serial port that speaks exactly the same protocol as the real firmware. It is useful for building the dashboard while the hardware is not ready.

```bash
python3 tools/arduino_simulator.py
```

1. In Node-RED, edit the **Arduino UNO** serial port and set it to `/tmp/ttyALARM`. Deploy.
2. Type commands in the simulator terminal: `pin` (arm/disarm), `reed`, `shock`, `laser`, `fail`, `ir`, `noobj`, `align`, `reset`. Type `help` for the full list.
3. When you are done, set the serial port back to `/dev/ttyACM0`.

The simulator uses a 3-second exit delay instead of 10 seconds.

## Measuring the Alert Delay

For each alert, Node-RED records the time between:

- **t₁:** the moment the Pi receives the line from the Arduino, and
- **t₂:** the moment the Telegram API answers `200 OK` to the HTTPS request.

The dashboard shows the last, average, min and max values. Every measurement is also appended to `latency.csv` (`timestamp,event,delay_ms`), ready to plot for the final slides. To compare networks, repeat the test over Ethernet and over Wi-Fi.

> The measurement covers Pi → Telegram servers. The final hop from Telegram to the phone is not included, because the phone does not report back when it receives the message.

## Important Notes

- **Do not close and reopen the serial port while the system is armed.** Every time the port is opened, the Arduino restarts and comes back **disarmed**. Node-RED keeps the port open all the time, but a **full Deploy** restarts it. Use **Deploy → Modified Nodes** while the system is armed. When the Arduino restarts, the Pi logs and sends the alert *"Arduino restarted (system is now disarmed)"*.
- **You cannot upload a new sketch from the Pi while Node-RED has the port open.** Upload from a laptop, or disable the serial node first.
- **The dashboard has no login.** Anyone on the same network can open it and disarm the system. This is acceptable for the class demo; adding authentication is listed as an extension.

## Troubleshooting

| Problem | Fix |
|---|---|
| Serial node shows "disconnected" | Check `ls /dev/ttyACM*`, the port in the config node, and that your user is in the `dialout` group |
| `/alarm` shows "Dashboard file not found" | `DASHBOARD_FILE` does not point to the copied `dashboard.html` |
| No Telegram messages | Check the token and chat ID; look at the warnings in the Node-RED debug panel (bug icon) |
| Dashboard shows "Reconnecting…" | Node-RED stopped or the Pi left the network; check `sudo systemctl status nodered` |
| Calibration values / IR codes | They appear in the Node-RED debug panel as **Arduino debug (INFO)** messages |
