/*
 * Bench test controlled over serial (9600 baud), same pins as WIRING.md.
 *
 * Commands (one character):
 *   R G B   turn the RGB LED red / green / blue      0   LED off
 *   Z z     buzzer on / off
 *   L l     laser on / off
 *
 * Every 100 ms it prints:  S reed=<0|1> shock=<pulses> ldr=<0-1023> laser=<0|1>
 * Keypad keys and IR codes are printed as soon as they happen:
 *   K <key>      I <protocol> <address> <command>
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

void setup() {
  pinMode(PIN_REED, INPUT);
  pinMode(PIN_SHOCK, INPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_LASER, OUTPUT);
  pinMode(PIN_LED_R, OUTPUT);
  pinMode(PIN_LED_G, OUTPUT);
  pinMode(PIN_LED_B, OUTPUT);
  led(0, 0, 0);
  attachInterrupt(digitalPinToInterrupt(PIN_SHOCK), onShock, CHANGE);
  IrReceiver.begin(PIN_IR, DISABLE_LED_FEEDBACK);
  Serial.begin(9600);
  Serial.println(F("READY"));
}

unsigned long lastReport = 0;

void loop() {
  while (Serial.available()) {
    switch (Serial.read()) {
      case 'R': led(1, 0, 0); break;
      case 'G': led(0, 1, 0); break;
      case 'B': led(0, 0, 1); break;
      case '0': led(0, 0, 0); break;
      case 'Z': digitalWrite(PIN_BUZZER, HIGH); break;
      case 'z': digitalWrite(PIN_BUZZER, LOW); break;
      case 'L': digitalWrite(PIN_LASER, HIGH); break;
      case 'l': digitalWrite(PIN_LASER, LOW); break;
    }
  }

  char key = keypad.getKey();
  if (key) {
    Serial.print(F("K "));
    Serial.println(key);
  }

  if (IrReceiver.decode()) {
    if (!(IrReceiver.decodedIRData.flags & IRDATA_FLAGS_IS_REPEAT)) {
      Serial.print(F("I "));
      Serial.print(getProtocolString(IrReceiver.decodedIRData.protocol));
      Serial.print(F(" addr=0x"));
      Serial.print(IrReceiver.decodedIRData.address, HEX);
      Serial.print(F(" cmd=0x"));
      Serial.print(IrReceiver.decodedIRData.command, HEX);
      Serial.print(F(" bits="));
      Serial.print(IrReceiver.decodedIRData.numberOfBits);
      Serial.print(F(" raw=0x"));
      Serial.println((uint32_t)IrReceiver.decodedIRData.decodedRawData, HEX);
    }
    IrReceiver.resume();
  }

  if (millis() - lastReport >= 100) {
    lastReport = millis();
    noInterrupts();
    unsigned int pulses = shockPulses;
    shockPulses = 0;
    interrupts();
    Serial.print(F("S reed="));
    Serial.print(digitalRead(PIN_REED));
    Serial.print(F(" shock="));
    Serial.print(pulses);
    Serial.print(F(" ldr="));
    Serial.print(analogRead(PIN_LDR));
    Serial.print(F(" laser="));
    Serial.println(digitalRead(PIN_LASER));
  }
}
