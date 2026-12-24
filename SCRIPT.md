# Presentation Script — IoT Anti-Theft Alarm System

**ACN Lab – IoT Project · Group 4**
Speakers follow the roles on slide 2. Target length: about 12 minutes plus the demo and Q&A.

| Speaker | Slides |
|---|---|
| Ayrton | 1 – 2, 6 – 8, 17 |
| Joaquín | 9 – 13 |
| Ignacio | 3 – 4 |
| Máximo | 5 |
| Fabián | 14 – 15 |
| Everyone | 16 (live demo) |

> **Before presenting — fix these in the slides:**
> 1. **System states slide:** the LED colors on the slide don't match the firmware. The code uses **Disarmed = green**, **Armed = solid blue**, **Arming = blinking blue**, **Alarm = flashing red**. This script follows the code. Either change the slide or swap the colors in `updateOutputs()`.
> 2. **Slide 3 (System Overview):** "Touch" should be **shock / vibration** (HW-513), and the object sensor is the **mini reed switch + magnet** (HW-497).
> 3. **Hardware** is now two slides: use `slides/hardware_1_wiring.png` and `slides/hardware_2_components.png`. Slide numbers in this script already include the extra slide.
4. **Pi & network and Dashboard** slides: use `slides/pi_network.png` and `slides/dashboard.png`.
5. **Code slides:** after merging ramjavi's branch, `updateLockout()` no longer exists. Replace it with `updateKeyTest()` on the Inputs slide, and add `playBeeps()` next to `beep()` on the Helper functions slide.

---

## Slide 1 — Title · *Ayrton* (~30 s)

> Good morning everyone. We are Group 4: Ayrton Vega, Joaquín Fernández, Ignacio Elizeche, Máximo Casalla and Fabián Ramos. Our project is an **IoT Anti-Theft Alarm System**. It protects a valuable object using three different sensors, and it can be armed, disarmed and monitored both locally and over the network.

## Slide 2 — Who did what · *Ayrton* (~40 s)

> We split the work into four roles.
> Ignacio and Máximo handled the **hardware**: wiring all the sensors, the RGB LED and the buzzer on the breadboard.
> Joaquín and I wrote the **Arduino code**: reading the sensors, the alarm logic and the USB output.
> Fabián took care of the **Raspberry Pi and the network** side, plus the **dashboard** and these slides.
> Each of us will present our own part. Ignacio, go ahead.

## Slide 3 — System Overview · *Ignacio* (~1 min)

> The system has four layers, from left to right.
> First, the **sensors**: a mini reed switch with a magnet that detects if the object is removed, a shock sensor that detects vibration, a laser with a photoresistor that acts as a tripwire, a numeric keypad, and an infrared receiver for a remote control.
> Second, the **Arduino UNO**. It runs all the alarm logic and drives the outputs: an RGB LED that shows the state and a buzzer that works as the siren.
> Third, the **Raspberry Pi**. It's connected to the Arduino by USB and works as the gateway between the hardware and the network.
> And fourth, the **dashboard**, where you can see the live state, the event log, and arm or disarm the system remotely.
> The key idea is that the Arduino keeps working on its own even if the network goes down. The Pi only adds remote access and alerts.

## Slide 4 — Hardware (wiring) · *Ignacio* (~1 min)

Image: `slides/hardware_1_wiring.png`

> This diagram shows how everything connects to the Arduino UNO. Inputs are on the left, outputs on the right, and the network on the far right.
> The object sits on top of the **mini reed switch**. The magnet is attached to the object, so if somebody lifts it, the reed opens and the Arduino sees it on pin 2.
> The **shock sensor** is on pin 3, which is an interrupt pin, so even a very short tap is never missed.
> The **laser** is driven by pin 13 and points straight at the **photoresistor** on analog pin A0. If someone crosses the beam, the light level changes.
> The **IR receiver** is on pin 4, and the **keypad** uses seven pins: D7, D8, D11, D12 and A1 to A3.
> On the output side we have the **RGB LED** on pins 9, 10 and 6, and the **active buzzer** on pin 5.
> Finally, the Arduino connects to the **Raspberry Pi** over USB, and the Pi reaches the dashboard and Telegram over the network. Máximo will explain the components in more detail.

## Slide 5 — Hardware (components) · *Máximo* (~1 min)

Image: `slides/hardware_2_components.png`

> Here is every component with its module code from the kit, its pin and its role. Three of them can trigger the alarm: the reed, the shock sensor and the laser. The keypad and the IR remote are for the user, and the LED and buzzer give feedback.
> Everything is mounted on one breadboard. Both power rails are fed from the Arduino's 5 V and GND, and each module has its own block of rows, so it's easy to trace a wire if something fails.
> We also had some real problems while building it.
> First, the original reed switch had a **cracked glass**, so we replaced it with the mini reed module.
> Second, the **buzzer was always sounding**, because its middle pin was connected to 5 V. Now only the plus pin goes to D5.
> And third, the **keypad connector was plugged in reversed**. Instead of rewiring, we remapped the pins in the code.
> Now I'll pass it to Ayrton for the code.

## Slide 6 — Arduino code: Libraries · *Ayrton* (~40 s)

> We only use two external libraries.
> **Keypad.h** scans the 4 by 3 matrix and gives us each key press. It also turns on the internal pull-up resistors, so the keypad needs no extra components.
> **IRremote.hpp** decodes the signals from the infrared remote. One detail: IRremote uses Timer 2 internally, so we chose an **active** buzzer, which doesn't need `tone()`, and we placed the LED on pins that don't conflict with that timer.

## Slide 7 — Debouncer helper · *Ayrton* (~40 s)

> Sensors are noisy. A reed switch can bounce, and the photoresistor can flicker for a millisecond. To avoid false alarms we wrote a small **Debouncer** struct.
> **update()** receives a condition and a time. It only returns true when the condition has stayed true *continuously* for that long: 200 milliseconds for the reed and 50 for the laser.
> **reset()** clears it. We call it every time the system is armed, so old readings don't carry over.

## Slide 8 — Helper functions (1) · *Ayrton* (~1 min)

> These are small helpers used everywhere.
> **onShock()** is the interrupt routine. It only sets a flag, so it stays as short as possible.
> **stateName()** and **reportState()** convert the current state to text and send it over USB, like `STATE:ARMED`. That's how the Pi always knows what is happening.
> **setState()** changes the state, saves the time, and reports it.
> **beep()** and **playBeeps()** play sounds **without blocking**. They only store when the sound starts and how long it lasts. During the siren they pause it for a moment, so the user can still hear the keypad beeps.
> **setLed()** turns the three colors on or off.
> And **objectPresent()** reads the reed switch and tells us if the magnet, and therefore the object, is still in place.
> Joaquín will continue.

## Slide 9 — Helper functions (2) · *Joaquín* (~1 min)

> The second group is about the laser and the PIN.
> **readLdrAverage()** takes eight readings of the photoresistor and averages them, to smooth out noise.
> **calibrateLaser()** is one of our favorite parts. Every time we arm, it measures the light with the laser **off** and then **on**, and puts the threshold right in the middle. So it adapts to the room's lighting automatically. If the difference is too small, it means the laser is not aligned, and it refuses to arm.
> **beamBroken()** compares the current reading against that threshold.
> **clearPin()** empties the typed digits, and **clearLockout()** resets the failed-attempt counter and unlocks the keypad.

## Slide 10 — State transitions · *Joaquín* (~1 min)

> The whole system is a **state machine**, and these four functions move between states.
> **enterDisarmed()** turns off the laser and goes to Disarmed.
> **startArming()** first checks that the object is actually there. If not, it reports an error and beeps. If it is, it turns on the laser and starts a **10-second exit delay**, so the owner can step away.
> **finishArming()** runs when those 10 seconds are over. It calibrates the laser, clears any old vibration, and enters Armed.
> **triggerAlarm()** turns off the laser, reports which sensor fired — REED, SHOCK or LASER — and goes into Alarm.

## Slide 11 — Inputs · *Joaquín* (~1 min 15 s)

> These functions read everything that comes into the Arduino.
> **checkSensors()** only runs while armed. It checks the reed, the shock flag and the laser, and triggers the alarm with the name of the sensor.
> **handleKeypad()** collects digits. Star clears the input, hash submits it.
> **submitPin()** compares it to the code. A correct PIN arms or disarms. A wrong one gives three quick beeps. After **three wrong attempts** the siren starts, even if the system was disarmed, and the keypad and the remote are **locked until someone unlocks it from the dashboard**. So a thief can't just keep guessing.
> **updateKeyTest()** is a wiring helper. After the command `CMD:KEYTEST`, each key press prints the two pins it connects. That's how we found out our keypad connector was plugged in reversed.
> **handleIR()** reads the remote control and disarms if it receives the authorized button.
> And **handleSerial()** with **processCommand()** receive commands from the Raspberry Pi: `CMD:ARM`, `CMD:DISARM`, `CMD:STATUS` and `CMD:KEYTEST`.

## Slide 12 — Outputs and main · *Joaquín* (~45 s)

> **updateOutputs()** controls the LED and the buzzer based on the current state, using only `millis()`. Nothing in our code uses long delays, so the Arduino is always responsive.
> **setup()** configures the pins, attaches the shock interrupt, starts the IR receiver and the serial port, and starts in Disarmed.
> **loop()** is very simple: read serial, the keypad (or the key test) and IR, handle the arming timer, check sensors if armed, and update the outputs. It runs thousands of times per second.

## Slide 13 — System states · *Joaquín* (~1 min)

> Here is the behavior from the user's point of view.
> **Disarmed**: the LED is **green**, the buzzer is off, and the laser is off.
> When you type the correct PIN, the system goes to **Arming**: the LED **blinks blue** and it beeps once per second for 10 seconds.
> Then it's **Armed**: the object is in place and the beam is intact. The LED is **solid blue** and the buzzer is silent.
> If the object is removed, the object is shaken, or the beam is broken, it goes to **Alarm**: the LED **flashes red** and the buzzer pulses like a siren. Three wrong PINs also start the alarm.
> To return to Disarmed you can use the keypad code, the IR remote, or the dashboard. After three wrong PINs, only the dashboard works.
> Now Fabián will explain how this reaches the network.

## Slide 14 — Pi & network · *Fabián* (~1 min 30 s)

Image: `slides/pi_network.png`

> The Raspberry Pi 4 is connected to the Arduino over USB, which appears as a serial port at 9600 baud.
> On the Pi we run **Node-RED**. It reads every line the Arduino sends — for example `STATE:ARMED` or `ALARM:LASER` — and turns it into a JSON event with a timestamp.
> Each event is saved to a log file, one JSON object per line, so we keep a full history even after a restart.
> Node-RED also exposes a small **REST API**: `GET /api/state` returns the current state and the recent events, and `POST /api/cmd` lets us send arm or disarm commands back down to the Arduino.
> For real-time updates it pushes every event through a **WebSocket**, so the dashboard updates instantly without refreshing.
> It sends **Telegram** messages to our phones over HTTPS: when an alarm goes off with the sensor that fired, when the system is armed or disarmed, and when there's a problem. We measure how long each alert takes to be delivered.
> The Pi also asks the Arduino for its state every 15 seconds. If the Arduino is silent for 40 seconds, the dashboard shows **Offline** and we get an alert.
> Security was important for us, because this dashboard can disarm the alarm. Node-RED only listens on the Pi itself. In front of it, **Caddy** forwards only the dashboard's own paths, and everything else gets a 404. And we reach it through **Tailscale**, a private network with HTTPS, so it is never exposed to the internet. The Node-RED editor can only be opened through an SSH tunnel.

## Slide 15 — Dashboard · *Fabián* (~1 min)

Image: `slides/dashboard.png`

> This is the dashboard. It's a web page served by the Pi, and it works on a laptop or a phone. You can even install it on the phone like an app.
> First you have to **sign in**. The password is stored only as a salted hash, the session uses a secure cookie, and after 5 wrong passwords the device is blocked for 15 minutes.
> At the top you see the **current state** with the same colors as the LED.
> There is a drawing of our real setup, and buttons to **arm** and **disarm** remotely. If the keypad is locked after three wrong PINs, the dashboard shows a notice, and this is the only place to unlock it.
> Below, there's the **event log**: every state change, every alarm with its sensor, and every wrong PIN attempt, with the time it happened.
> Now let's show it working for real.

## Slide 16 — Live demo · *Everyone* (~3 min)

Suggested roles: **Fabián** on the laptop with the dashboard, **Ignacio** handles the object, **Máximo** breaks the beam, **Ayrton** uses the keypad, **Joaquín** narrates.

| Step | Who acts | Joaquín says |
|---|---|---|
| 1. Arm from the dashboard | Fabián | "Fabián is arming the system from the dashboard. You can see the LED blinking blue during the 10-second exit delay… and now it's solid blue: the system is armed." |
| 2. Remove the object | Ignacio | "Now Ignacio lifts the object from its place." *(alarm sounds)* "The alarm goes off, the LED flashes red, and on the dashboard we see `ALARM: REED`. The phone also receives the Telegram alert." |
| 3. Disarm with the numpad or IR | Ayrton | "Ayrton types the PIN and presses hash." *(alarm stops)* "The alarm stops, the LED turns green, and the event is logged." |
| 4. Break the laser beam | Máximo | "We arm again and put the object back. This time Máximo puts his hand through the laser beam." *(alarm sounds)* "Alarm again, this time the log says `ALARM: LASER`." |
| 5. Disarm from the dashboard | Fabián | "And finally Fabián disarms it remotely from the dashboard. The alarm stops and that's also recorded in the log." |

> **Backup plan:** if the network fails during the demo, show that the Arduino still works alone with the keypad. If the laser is misaligned and arming fails, say: "The system refused to arm because the laser isn't aligned — that's the calibration check we explained," then realign and retry.

## Slide 17 — Q&A · *Ayrton* (~15 s)

> To summarize: we built a three-sensor anti-theft alarm that works on its own with the Arduino, and connected it to the network through a Raspberry Pi for remote control, a live dashboard and instant alerts.
> Thank you for your attention. We're happy to answer any questions.

---

### Likely questions and who answers

| Question | Answer (short) | Who |
|---|---|---|
| Why use three sensors? | Each covers a different attack: lifting the object (reed), shaking or hitting it (shock), and approaching it (laser). | Ignacio |
| What if the network or the Pi goes down? | The Arduino keeps working alone. The alarm, keypad and IR don't depend on the network. | Ayrton |
| Why not send the data directly from the Arduino? | The UNO has no network interface. The Pi works as a gateway, which is the architecture the course asks for. | Fabián |
| How do you avoid false alarms? | Debouncing on the reed and laser, automatic laser calibration, and ignoring vibrations from the arming beeps. | Joaquín |
| Is the PIN secure? | It's a demo PIN, but three wrong attempts start the siren and lock the keypad and the remote until someone unlocks it from the dashboard, which needs a password. | Joaquín |
| Can someone on the internet open the dashboard? | No. It's only reachable through Tailscale, our private network, with HTTPS and a password. Node-RED itself only listens on the Pi. | Fabián |
| Why Telegram and not LINE? | LINE Notify was discontinued; the Telegram Bot API is free and simple. | Fabián |
