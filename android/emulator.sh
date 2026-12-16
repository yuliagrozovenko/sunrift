#!/usr/bin/env bash
# Только GitHub-hosted CI. Отдельные AVD, порт и адрес ADB для этого запуска.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "${GITHUB_ACTIONS:-}" != true || "${RUNNER_ENVIRONMENT:-}" != github-hosted ]]; then
  echo 'Only available on GitHub-hosted runners.' >&2
  exit 1
fi
unset ANDROID_SERIAL ADB_SERVER_SOCKET ANDROID_ADB_SERVER_PORT ANDROID_ADB_SERVER_ADDRESS
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
test -w /dev/kvm
port=5594
serial="emulator-$port"
avd_root=$(mktemp -d)
export ANDROID_AVD_HOME="$avd_root"
name="SunriftCI_${avd_root##*.}"
image="system-images;android-35;google_apis;x86_64"
pid=''
cleanup() {
  if [[ -n "$pid" ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  find "$avd_root" -depth -delete
}
trap cleanup EXIT
sdkmanager "platform-tools" "emulator" "$image"
echo no | avdmanager create avd --name "$name" --package "$image" --device pixel_6
emulator -avd "$name" -port "$port" -no-window -no-snapshot -no-boot-anim -no-audio -gpu swiftshader >dist/rustore/emulator.log 2>&1 &
pid=$!
device() { timeout 30 adb -s "$serial" "$@"; }
timeout 240 adb -s "$serial" wait-for-device
kill -0 "$pid"
actual=$(device emu avd name | tr -d '\r' | sed -n '1p')
[[ "$actual" == "$name" ]] || { echo 'Unexpected emulator'; exit 1; }
ready=false
for attempt in {1..120}; do
  kill -0 "$pid"
  if [[ "$(device shell getprop sys.boot_completed | tr -d '\r')" = 1 ]]; then
    ready=true
    break
  fi
  sleep 2
done
[[ "$ready" == true ]] || { echo 'Boot timed out'; exit 1; }
[[ "$(device shell getprop ro.kernel.qemu | tr -d '\r')" = 1 || "$(device shell getprop ro.boot.qemu | tr -d '\r')" = 1 ]]
[[ "$(device emu avd name | tr -d '\r' | sed -n '1p')" == "$name" ]]
kill -0 "$pid"
device shell input keyevent KEYCODE_WAKEUP
device shell wm dismiss-keyguard
device shell svc wifi disable
device shell svc data disable
device shell cmd connectivity airplane-mode enable
test "$(device shell settings get global airplane_mode_on | tr -d '\r')" = 1
python3 android/device.py "$serial" "$name" 2>&1 | tee dist/rustore/device-check.log
