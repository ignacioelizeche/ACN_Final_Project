#!/bin/bash
# Adds a Wi-Fi network to the Pi, such as a phone hotspot. The Pi remembers
# every network added here and joins whichever is in range.
# Usage: bash wifi.sh
# It saves the network, then tests it in the background and goes back to the
# previous one, because the test can cut the connection you are using.
# The result is written to ~/alarm-setup/wifi-test.log.
set -u
export LC_ALL=C.UTF-8                   # Keeps accents in names, such as "iPhone de José"
LOG="${HOME:-/tmp}/alarm-setup/wifi-test.log"   # systemd starts the test without HOME

if [ "${1:-}" = --test ]; then        # Started by the code at the end, as root
  profile=$2; before=$3; LOG=$4
  sleep 3
  if ! nmcli --wait 40 connection up "$profile" >/dev/null 2>&1; then
    result="FAILED: could not join $profile. Wrong password, or the network is not in range."
  else
    sleep 3
    code=$(curl -s --interface wlan0 -o /dev/null -w '%{http_code}' --max-time 20 https://api.telegram.org)
    if [ "$code" = 000 ]; then
      result="FAILED: joined $profile, but it has no internet."
    else
      result="OK: joined $profile and the internet works."
    fi
  fi
  if [ -n "$before" ] && [ "$before" != "$profile" ]; then
    for try in 1 2 3; do nmcli --wait 40 connection up "$before" >/dev/null 2>&1 && break; sleep 5; done
  fi
  echo "$result Now on: $(nmcli -g GENERAL.CONNECTION device show wlan0)" > "$LOG"
  exit
fi

echo "Looking for Wi-Fi networks..."
mapfile -t names < <(sudo LC_ALL=C.UTF-8 nmcli -e no -g SSID device wifi list --rescan yes | awk 'NF && !seen[$0]++')
echo
for i in "${!names[@]}"; do echo "  $((i + 1))) ${names[$i]}"; done
echo
echo "Not in the list? Turn the hotspot on, stay on its screen, and press Enter to look again."
read -rp "Number of the network to add: " n
if ! [[ $n =~ ^[0-9]{1,3}$ ]] || (( 10#$n < 1 || 10#$n > ${#names[@]} )); then
  exit 1
fi
name=${names[$((10#$n - 1))]}
before=$(nmcli -g GENERAL.CONNECTION device show wlan0)
if [ "$name" = "$before" ]; then
  echo "The Pi is already on $name."
  exit 1
fi

echo
echo "The letters do not show while you type. The password stays on the Pi."
IFS= read -rsp "Password for $name: " password
echo
if [ ${#password} -lt 8 ]; then
  echo "Wi-Fi passwords have 8 characters or more."
  exit 1
fi
if ! nmcli connection show "$name" >/dev/null 2>&1; then
  sudo LC_ALL=C.UTF-8 nmcli connection add type wifi ifname wlan0 con-name "$name" ssid "$name" \
    connection.autoconnect no wifi-sec.key-mgmt wpa-psk >/dev/null || exit 1
fi
# Through standard input, so the password never shows in the process list.
printf 'set 802-11-wireless-security.psk %s\nsave persistent\nquit\n' "$password" | sudo LC_ALL=C.UTF-8 nmcli connection edit "$name" >/dev/null || exit 1
unset password
# Power saving makes the Pi slow to answer. Retries 0 = never stop trying.
sudo LC_ALL=C.UTF-8 nmcli connection modify "$name" 802-11-wireless.powersave 2 connection.autoconnect-retries 0 connection.autoconnect yes
rm -f "$LOG"
sudo systemd-run -q bash "$(realpath "$0")" --test "$name" "$before" "$LOG" || exit 1
echo
echo "Saved. The Pi is now testing it, which takes about a minute. Keep the hotspot on."
