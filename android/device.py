"""Instrumented smoke through accessible UI only, on a fresh isolated emulator."""
from pathlib import Path
import os
import sys
import re
import subprocess
import time
import xml.etree.ElementTree as ET

if os.getenv('GITHUB_ACTIONS') != 'true' or os.getenv('RUNNER_ENVIRONMENT') != 'github-hosted':
    raise SystemExit('Only available on GitHub-hosted runners')
if not __debug__:
    raise SystemExit('Python assertions must be enabled')
for key in ('ANDROID_SERIAL', 'ADB_SERVER_SOCKET', 'ANDROID_ADB_SERVER_PORT', 'ANDROID_ADB_SERVER_ADDRESS'):
    os.environ.pop(key, None)
SERIAL, AVD = sys.argv[1:]
if SERIAL != 'emulator-5594' or not re.fullmatch('SunriftCI_[a-zA-Z0-9]+', AVD):
    raise SystemExit('Explicit disposable emulator required')

BASE = 'ru.yuliagrozovenko.sunrift'
OUT = Path('dist/rustore/device')
OUT.mkdir(parents=True, exist_ok=True)


def adb(*args, binary=False):
    data = subprocess.check_output(['adb', '-s', SERIAL, *map(str, args)], timeout=40)
    return data if binary else data.decode('utf-8', errors='replace').strip()


def locate(pattern, tap=False):
    deadline = time.monotonic() + 55
    while time.monotonic() < deadline:
        dump = adb('exec-out', 'uiautomator', 'dump', '/dev/tty')
        if '<hierarchy' not in dump:
            time.sleep(1)
            continue
        tree = ET.fromstring(dump[dump.index('<hierarchy'):dump.index('</hierarchy>') + 12])
        for item in tree.iter('node'):
            name = ' '.join((item.get('text',''), item.get('content-desc','')))
            if re.search(pattern, name, re.I) and item.get('enabled') == 'true':
                x, y, w, h = map(int, re.findall(r'\d+', item.get('bounds')))
                if w > x and h > y:
                    if tap:
                        adb('shell', 'input', 'tap', (x+w)//2, (y+h)//2)
                    return
        time.sleep(1)
    raise RuntimeError('No matching UI element: ' + pattern)


def launch(package):
    result = adb('shell', 'am', 'start', '-W', '-n', package + '/' + BASE + '.GameActivity')
    assert 'Status: ok' in result, result


def capture(label):
    data = adb('exec-out', 'screencap', '-p', binary=True)
    assert data.startswith(b'\x89PNG') and len(data) > 20000, label
    (OUT / (label + '.png')).write_bytes(data)


if adb('emu', 'avd', 'name').splitlines()[0] != AVD:
    raise SystemExit('Unexpected AVD name')
if adb('shell', 'getprop', 'sys.boot_completed') != '1':
    raise SystemExit('Incomplete emulator boot')
if all(adb('shell', 'getprop', key) != '1' for key in ('ro.kernel.qemu', 'ro.boot.qemu')):
    raise SystemExit('Not a disposable emulator')
for variant in ['preview', 'demo']:
    package = BASE + '.' + variant
    file = Path('dist/rustore/sunrift-' + variant + '.apk')
    assert not adb('shell', 'pm', 'list', 'packages', package), 'Requires clean emulator'
    assert 'Success' in adb('install', file)
    launch(package)
    locate('В бой', tap=True)
    locate('Рывок')
    capture(variant + '-arena')
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
    locate('Выбор арены')
    capture(variant + '-pause')
    locate('Продолжить', tap=True)
    locate('Рывок')
    adb('shell', 'input', 'keyevent', 'KEYCODE_HOME')
    time.sleep(2)
    launch(package)
    locate('Выбор арены')
    adb('shell', 'am', 'force-stop', package)
    assert 'Success' in adb('install', '-r', file)
    launch(package)
    locate('Продолжить бой')
    capture(variant + '-resume')
    adb('shell', 'am', 'force-stop', package)
    print(package, 'PASS: touch, Back, Home, reinstall, local progress')
