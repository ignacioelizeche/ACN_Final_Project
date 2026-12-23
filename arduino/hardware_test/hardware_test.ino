/*
 * Hardware test for the anti-theft alarm (same pins as WIRING.md).
 *
 * On start: RGB LED red → green → blue, then a buzzer beep.
 * The laser stays on all the time. Twice per second, it prints:
 *   REED=<level>  SHOCK=<pulses since last line>  LDR=<value>
 * and immediately prints every keypad key and every IR code received.
 * Open the Serial Monitor at 9600 baud.
 */

#include <Keypad.h>
#include <IRremote.hpp>

const uint8_t PIN_REED = 2, PIN_SHOCK = 3, PIN_IR = 4, PIN_BUZZER = 5;
const uint8_t PIN_LED_B = 6, PIN_LED_R = 9, PIN_LED_G = 10, PIN_LASER = 13;
const uint8_t PIN_LDR = A0;

char keys[4][3] = {{'1','2','3'}, {'4','5','6'}, {'7','8','9'}, {'*','0','#'}};
// Keypad connector is plugged in reversed: R1→A3, R2→A2, R3→A1, R4→D12, C1→D11, C2→D8, C3→D7
byte rowPins[4] = {A3, A2, A1, 12};
byte colPins[3] = {11, 8, 7};
Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, 4, 3);

volatile unsigned int shockPulses = 0;
void onShock() { shockPulses++; }

void led(bool r, bool g, bool b) {
  digitalWrite(PIN_LED_R, r);
  digitalWrite(PIN_LED_G, g);
  digitalWrite(PIN_LED_B, b);
}

int readLdr() {
  long sum = 0;
  for (int i = 0; i < 8; i++) { sum += analogRead(PIN_LDR); delay(2); }
  return sum / 8;
}

void setup() {
  pinMode(PIN_REED, INPUT);
  pinMode(PIN_SHOCK, INPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_LASER, OUTPUT);
  pinMode(PIN_LED_R, OUTPUT);
  pinMode(PIN_LED_G, OUTPUT);
  pinMode(PIN_LED_B, OUTPUT);
  attachInterrupt(digitalPinToInterrupt(PIN_SHOCK), onShock, CHANGE);
  IrReceiver.begin(PIN_IR, DISABLE_LED_FEEDBACK);
  Serial.begin(9600);
  Serial.println(F("TEST:START"));

  Serial.println(F("TEST:LED red"));   led(1, 0, 0); delay(700);
  Serial.println(F("TEST:LED green")); led(0, 1, 0); delay(700);
  Serial.println(F("TEST:LED blue"));  led(0, 0, 1); delay(700);
  led(0, 0, 0);
  Serial.println(F("TEST:BUZZER beep"));
  digitalWrite(PIN_BUZZER, HIGH); delay(300); digitalWrite(PIN_BUZZER, LOW);
  digitalWrite(PIN_LASER, HIGH);
  Serial.println(F("TEST:LOOP"));
}

unsigned long lastReport = 0;

void loop() {
  char key = keypad.getKey();
  if (key) {
    Serial.print(F("KEY "));
    Serial.println(key);
    digitalWrite(PIN_BUZZER, HIGH); delay(40); digitalWrite(PIN_BUZZER, LOW);
  }

  if (IrReceiver.decode()) {
    if (!(IrReceiver.decodedIRData.flags & IRDATA_FLAGS_IS_REPEAT)) {
      Serial.print(F("IR protocol="));
      Serial.print(getProtocolString(IrReceiver.decodedIRData.protocol));
      Serial.print(F(" address=0x"));
      Serial.print(IrReceiver.decodedIRData.address, HEX);
      Serial.print(F(" command=0x"));
      Serial.println(IrReceiver.decodedIRData.command, HEX);
    }
    IrReceiver.resume();
  }

  if (millis() - lastReport >= 500) {
    lastReport = millis();
    int ldr = readLdr();  // Laser stays on all the time (set in setup)

    noInterrupts();
    unsigned int pulses = shockPulses;
    shockPulses = 0;
    interrupts();

    Serial.print(F("REED="));
    Serial.print(digitalRead(PIN_REED) ? F("HIGH") : F("LOW "));
    Serial.print(F("  SHOCK="));
    Serial.print(pulses);
    Serial.print(F("  LDR="));
    Serial.println(ldr);
  }
}
