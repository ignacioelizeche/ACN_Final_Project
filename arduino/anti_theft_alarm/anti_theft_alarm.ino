/*
 * IoT Anti-Theft Alarm System — Arduino UNO firmware
 * Advanced Computer Networks · IoT Hands-on Project
 *
 * Reads the sensors (reed switch, shock sensor, laser tripwire), handles
 * the keypad and IR remote, drives the RGB LED and buzzer, and talks to
 * the Raspberry Pi over USB serial (9600 baud). See PROPOSAL.md (section 8)
 * for the protocol and WIRING.md for the connections.
 *
 * Required libraries (Arduino IDE → Library Manager):
 *   - Keypad   (Mark Stanley, Alexander Brevig)
 *   - IRremote (shirriff, z3t0, ArminJo) — version 4.x
 *
 * The whole loop is non-blocking (millis-based), so the keypad, the IR
 * receiver and the serial port are always responsive. The only short
 * blocking step is the laser calibration (~300 ms) at the end of arming.
 */

#include <Keypad.h>
#include <IRremote.hpp>

// ============================================================================
// Pins (must match WIRING.md)
// ============================================================================
const uint8_t PIN_REED   = 2;   // Mini reed switch S (HW-497 / KY-021)
const uint8_t PIN_SHOCK  = 3;   // Shock sensor S (interrupt)
const uint8_t PIN_IR     = 4;   // IR receiver S
const uint8_t PIN_BUZZER = 5;   // Active buzzer S
const uint8_t PIN_LED_B  = 6;   // RGB LED blue  (via 220 Ω)
const uint8_t PIN_LED_R  = 9;   // RGB LED red   (via 220 Ω)
const uint8_t PIN_LED_G  = 10;  // RGB LED green (via 220 Ω)
const uint8_t PIN_LASER  = 13;  // Laser emitter S
const uint8_t PIN_LDR    = A0;  // Photoresistor S

const byte KP_ROWS = 4;
const byte KP_COLS = 3;
char keys[KP_ROWS][KP_COLS] = {
  {'1', '2', '3'},
  {'4', '5', '6'},
  {'7', '8', '9'},
  {'*', '0', '#'}
};
// Keypad connector is plugged in reversed: R1→A3, R2→A2, R3→A1, R4→D12, C1→D11, C2→D8, C3→D7
byte rowPins[KP_ROWS] = {A3, A2, A1, 12};
byte colPins[KP_COLS] = {11, 8, 7};
Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, KP_ROWS, KP_COLS);

// ============================================================================
// Settings — adjust these after testing your hardware
// ============================================================================
const char          PIN_CODE[]            = "1234";  // Change before the demo
const uint8_t       MAX_PIN_LEN           = 8;
const unsigned long PIN_INPUT_TIMEOUT_MS  = 10000;   // Clear half-typed PINs
const uint8_t       MAX_FAILED_ATTEMPTS   = 3;
const unsigned long LOCKOUT_MS            = 30000;
const unsigned long EXIT_DELAY_MS         = 10000;

// Level the reed switch outputs while the magnet IS present.
// Check it with the wiring test (WIRING.md, step 4) and flip it if needed.
const uint8_t       REED_MAGNET_LEVEL     = LOW;
const unsigned long REED_DEBOUNCE_MS      = 200;

// Minimum difference between "laser on" and "laser off" readings for the
// beam to count as aligned. Raise it if ambient light causes false alarms.
const int           LASER_MIN_DELTA       = 50;
const unsigned long LASER_DEBOUNCE_MS     = 50;

// Authorized IR button. Press the button you want to use and read the
// "INFO:IR address=... command=..." line in the Serial Monitor.
const uint16_t      IR_DISARM_ADDRESS     = 0x00;
const uint16_t      IR_DISARM_COMMAND     = 0x45;

// Set to true if the RGB module is common-anode (colors appear inverted).
const bool          LED_COMMON_ANODE      = false;

// ============================================================================
// State
// ============================================================================
enum State { DISARMED, ARMING, ARMED, ALARM };

State         state      = DISARMED;
unsigned long stateSince = 0;

char          pinBuffer[MAX_PIN_LEN + 1];
uint8_t       pinLen         = 0;
unsigned long lastKeyAt      = 0;
uint8_t       failedAttempts = 0;
bool          lockedOut      = false;
unsigned long lockoutStart   = 0;

volatile bool shockDetected = false;

int  laserThreshold = 0;
bool beamIsHigh     = true;  // true if the reading goes UP when the beam hits

unsigned long beepStart = 0;
unsigned long beepLen   = 0;

char    serialBuf[32];
uint8_t serialLen = 0;

// Reports true once a condition has been continuously true for holdMs.
struct Debouncer {
  bool          active = false;
  unsigned long since  = 0;

  bool update(bool condition, unsigned long holdMs) {
    if (!condition) {
      active = false;
      return false;
    }
    if (!active) {
      active = true;
      since  = millis();
    }
    return millis() - since >= holdMs;
  }

  void reset() { active = false; }
};

Debouncer reedDebounce;
Debouncer laserDebounce;

// ============================================================================
// Helpers
// ============================================================================
void onShock() {
  shockDetected = true;
}

const char *stateName(State s) {
  switch (s) {
    case DISARMED: return "DISARMED";
    case ARMING:   return "ARMING";
    case ARMED:    return "ARMED";
    case ALARM:    return "ALARM";
  }
  return "UNKNOWN";
}

void reportState() {
  Serial.print(F("STATE:"));
  Serial.println(stateName(state));
}

void setState(State s) {
  state      = s;
  stateSince = millis();
  reportState();
}

void beep(unsigned long ms) {
  beepStart = millis();
  beepLen   = ms;
}

void setLed(bool r, bool g, bool b) {
  digitalWrite(PIN_LED_R, r != LED_COMMON_ANODE);
  digitalWrite(PIN_LED_G, g != LED_COMMON_ANODE);
  digitalWrite(PIN_LED_B, b != LED_COMMON_ANODE);
}

bool objectPresent() {
  return digitalRead(PIN_REED) == REED_MAGNET_LEVEL;
}

int readLdrAverage() {
  long sum = 0;
  for (uint8_t i = 0; i < 8; i++) {
    sum += analogRead(PIN_LDR);
    delay(2);
  }
  return sum / 8;
}

// Measures the photoresistor with the laser off and on, and sets the
// threshold halfway between both. Works regardless of how the module is
// wired (reading going up or down with light).
bool calibrateLaser() {
  digitalWrite(PIN_LASER, LOW);
  delay(150);
  int ambient = readLdrAverage();

  digitalWrite(PIN_LASER, HIGH);
  delay(150);
  int beam = readLdrAverage();

  Serial.print(F("INFO:LASER ambient="));
  Serial.print(ambient);
  Serial.print(F(" beam="));
  Serial.println(beam);

  if (abs(beam - ambient) < LASER_MIN_DELTA) {
    return false;
  }
  beamIsHigh     = beam > ambient;
  laserThreshold = (beam + ambient) / 2;
  return true;
}

bool beamBroken() {
  int value = analogRead(PIN_LDR);
  return beamIsHigh ? value < laserThreshold : value > laserThreshold;
}

void clearPin() {
  pinLen       = 0;
  pinBuffer[0] = '\0';
}

void clearLockout() {
  failedAttempts = 0;
  lockedOut      = false;
}

// ============================================================================
// State transitions
// ============================================================================
void enterDisarmed() {
  digitalWrite(PIN_LASER, LOW);
  setState(DISARMED);
}

void startArming() {
  if (!objectPresent()) {
    Serial.println(F("ERR:NO_OBJECT"));
    beep(600);
    return;
  }
  digitalWrite(PIN_LASER, HIGH);  // On during the exit delay to help alignment
  setState(ARMING);
}

void finishArming() {
  if (!calibrateLaser()) {
    Serial.println(F("ERR:LASER_ALIGN"));
    beep(600);
    enterDisarmed();
    return;
  }
  noInterrupts();
  shockDetected = false;  // Ignore vibrations from placing the object / beeps
  interrupts();
  reedDebounce.reset();
  laserDebounce.reset();
  setState(ARMED);
}

void triggerAlarm(const char *sensor) {
  digitalWrite(PIN_LASER, LOW);
  Serial.print(F("ALARM:"));
  Serial.println(sensor);
  setState(ALARM);
}

// ============================================================================
// Inputs
// ============================================================================
void checkSensors() {
  noInterrupts();
  bool shock    = shockDetected;
  shockDetected = false;
  interrupts();

  if (reedDebounce.update(!objectPresent(), REED_DEBOUNCE_MS)) {
    triggerAlarm("REED");
  } else if (shock) {
    triggerAlarm("SHOCK");
  } else if (laserDebounce.update(beamBroken(), LASER_DEBOUNCE_MS)) {
    triggerAlarm("LASER");
  }
}

void submitPin() {
  bool correct = pinLen > 0 && strcmp(pinBuffer, PIN_CODE) == 0;
  clearPin();

  if (!correct) {
    failedAttempts++;
    if (failedAttempts >= MAX_FAILED_ATTEMPTS) {
      lockedOut    = true;
      lockoutStart = millis();
      Serial.println(F("AUTH:LOCKOUT"));
    } else {
      Serial.println(F("AUTH:FAIL"));
    }
    beep(600);
    return;
  }

  failedAttempts = 0;
  beep(150);
  if (state == DISARMED) {
    startArming();
  } else {
    enterDisarmed();  // Cancels arming, disarms, or stops the alarm
  }
}

void handleKeypad() {
  char key = keypad.getKey();

  if (!key) {
    if (pinLen > 0 && millis() - lastKeyAt > PIN_INPUT_TIMEOUT_MS) {
      clearPin();
    }
    return;
  }
  if (lockedOut) {
    return;
  }

  lastKeyAt = millis();
  beep(40);

  if (key == '*') {
    clearPin();
  } else if (key == '#') {
    submitPin();
  } else if (pinLen < MAX_PIN_LEN) {
    pinBuffer[pinLen++] = key;
    pinBuffer[pinLen]   = '\0';
  }
}

void updateLockout() {
  if (lockedOut && millis() - lockoutStart >= LOCKOUT_MS) {
    clearLockout();
    Serial.println(F("INFO:LOCKOUT_END"));
  }
}

void handleIR() {
  if (!IrReceiver.decode()) {
    return;
  }

  IRData &data = IrReceiver.decodedIRData;
  bool isRepeat = data.flags & IRDATA_FLAGS_IS_REPEAT;

  if (!isRepeat && data.protocol != UNKNOWN) {
    Serial.print(F("INFO:IR address=0x"));
    Serial.print(data.address, HEX);
    Serial.print(F(" command=0x"));
    Serial.println(data.command, HEX);

    if (data.address == IR_DISARM_ADDRESS &&
        data.command == IR_DISARM_COMMAND &&
        state != DISARMED) {
      clearLockout();
      clearPin();
      beep(150);
      enterDisarmed();
    }
  }
  IrReceiver.resume();
}

void processCommand(const char *cmd) {
  if (strcmp(cmd, "CMD:ARM") == 0) {
    if (state == DISARMED) {
      startArming();
    } else {
      reportState();
    }
  } else if (strcmp(cmd, "CMD:DISARM") == 0) {
    clearLockout();
    clearPin();
    if (state != DISARMED) {
      enterDisarmed();
    } else {
      reportState();
    }
  } else if (strcmp(cmd, "CMD:STATUS") == 0) {
    reportState();
  } else {
    Serial.println(F("ERR:UNKNOWN_CMD"));
  }
}

void handleSerial() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') {
      if (serialLen > 0) {
        serialBuf[serialLen] = '\0';
        processCommand(serialBuf);
        serialLen = 0;
      }
    } else if (serialLen < sizeof(serialBuf) - 1) {
      serialBuf[serialLen++] = c;
    }
  }
}

// ============================================================================
// Outputs
// ============================================================================
void updateOutputs() {
  unsigned long now = millis();
  bool blinkSlow = (now / 500) % 2;
  bool blinkFast = (now / 250) % 2;
  bool blinkLock = (now / 100) % 2;

  // RGB LED
  if (lockedOut) {
    setLed(blinkLock, false, false);
  } else {
    switch (state) {
      case DISARMED: setLed(false, true, false);     break;
      case ARMING:   setLed(false, false, blinkSlow); break;
      case ARMED:    setLed(false, false, true);      break;
      case ALARM:    setLed(blinkFast, false, false); break;
    }
  }

  // Buzzer
  bool buzz = now - beepStart < beepLen;
  if (state == ALARM) {
    buzz = (now / 300) % 2;                           // Pulsing siren
  } else if (state == ARMING) {
    buzz = buzz || (now - stateSince) % 1000 < 80;    // Slow beep each second
  }
  digitalWrite(PIN_BUZZER, buzz);
}

// ============================================================================
// Main
// ============================================================================
void setup() {
  pinMode(PIN_REED, INPUT);
  pinMode(PIN_SHOCK, INPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_LASER, OUTPUT);
  pinMode(PIN_LED_R, OUTPUT);
  pinMode(PIN_LED_G, OUTPUT);
  pinMode(PIN_LED_B, OUTPUT);
  digitalWrite(PIN_LASER, LOW);
  digitalWrite(PIN_BUZZER, LOW);

  attachInterrupt(digitalPinToInterrupt(PIN_SHOCK), onShock, CHANGE);

  // LED feedback must stay disabled: it would blink pin 13 (the laser).
  IrReceiver.begin(PIN_IR, DISABLE_LED_FEEDBACK);

  clearPin();
  Serial.begin(9600);
  Serial.println(F("INFO:READY"));
  setState(DISARMED);
}

void loop() {
  handleSerial();
  handleKeypad();
  handleIR();
  updateLockout();

  if (state == ARMING && millis() - stateSince >= EXIT_DELAY_MS) {
    finishArming();
  } else if (state == ARMED) {
    checkSensors();
  }

  updateOutputs();
}
