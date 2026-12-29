# Dotwave on Linux

Run `./dotwave` from the extracted `dotwave-linux` directory. The editor runs offline and opens its own window. Use your regular desktop account. No administrator privileges are needed to design, preview, import or export.

## Requirements

Use Python 3.10 or later with PyQt6, Qt WebEngine and Qt WebChannel. Bluetooth uses BlueZ and Python GObject with Gio. USB uses the kernel's hidraw driver directly.

On openSUSE Tumbleweed with Python 3.13, the packages are

```sh
sudo zypper install python313-PyQt6 python313-PyQt6-WebEngine python313-gobject bluez
```

On Debian 13, install the distribution's [WebEngine](https://packages.debian.org/trixie/python3-pyqt6.qtwebengine) and [WebChannel](https://packages.debian.org/trixie/python3-pyqt6.qtwebchannel) bindings with

```sh
sudo apt install python3-pyqt6 python3-pyqt6.qtwebengine python3-pyqt6.qtwebchannel python3-gi bluez
```

If you are working from source, build the shared editor once with Node.js and npm. Skip this step for a packaged copy.

```sh
npm ci
npm run build
./dotwave
```

For an application menu entry, run `./dotwave --install`. It copies the current build under `${XDG_DATA_HOME:-$HOME/.local/share}/dotwave` and creates `applications/dotwave.desktop` in the same data directory. Repeat after rebuilding to install an update. Remove those two paths to uninstall. Qt keeps the editor's local storage in a separate profile. Export important projects before clearing application data.

## Connect over USB

1. Plug in the badge using a data cable. Run `./dotwave --diagnose`. This checks the attached interfaces without opening a device for writing. It works even before building the editor.
2. Look for `0416:5020` and a path such as `/dev/hidraw1`. A product name like `wch.cn CH583` is normal. If access already says **ready**, skip the permission steps.
3. For permanent access on desktops with systemd-logind, install the included udev rule. It grants the active local user access to hidraw nodes matching this USB vendor and product.

```sh
sudo install -m 0644 linux/70-dotwave.rules /etc/udev/rules.d/70-dotwave.rules
sudo udevadm control --reload-rules
```

Unplug and replug the badge normally, then rerun `./dotwave --diagnose`. To undo the change, remove the installed rule, reload the rules and reconnect the badge.

For one connection only, you can instead grant write access to your account with `setfacl` from the `acl` package. Replace the example path with the exact path in the current diagnostic output. Device numbers can change after reconnecting.

```sh
grep -Fxq 'HID_ID=0003:00000416:00005020' /sys/class/hidraw/hidraw1/device/uevent &&
  sudo setfacl -m "u:$(id -un):-w-" /dev/hidraw1
```

Keep the editor running as your usual user. Scan again in the editor and select the badge. A transfer replaces the badge's stored program. Leave it connected until the transfer finishes. If you interrupt a transfer, resend the full program. USB success reports that Linux accepted all [hidraw reports](https://docs.kernel.org/hid/hidraw.html). Check the display to confirm playback.

Cancellation prevents further reports. A USB report already in progress can finish before Linux returns control to the app. Dotwave checks the 30-second USB and 150-second Bluetooth transfer deadlines before and after each packet.

If no interface appears, check the cable and try a direct USB port. Dotwave looks for a USB HID interface with unnumbered 64-byte output reports. A charging cable, a different USB protocol or a sandbox without device access can prevent detection.

## Check or send a binary from a terminal

Use **Send to badge → Binary** in either app to save a program. The sample pack also contains `hello.bin`, the three-message demo with the animated skyline. In a source checkout, `npm run examples` creates it in `build/`. The following commands need only Python 3.10+ and the supplied Linux files.

```sh
./dotwave --inspect build/hello.bin
./dotwave --send-usb build/hello.bin --device /dev/hidraw1
```

Use the path from `./dotwave --diagnose`, or omit `--device` when exactly one badge is attached. **Inspect** validates the unpadded binary, displays the first 44 stored columns of each message and reports the number of USB packets without scanning for devices. **Send** also checks access, shows the USB target and waits for you to type `SEND` before replacing the entire stored program. The writer rechecks the device identity after confirmation. It does not change permissions. A successful write means Linux accepted the reports. Check the display on the badge.

## Connect over Bluetooth

Turn on Bluetooth in desktop settings and put the badge in its Bluetooth transfer mode. Close other apps connected to it. Run `./dotwave --diagnose --ble` to scan for five seconds without connecting. The app searches via the first powered adapter for names including LSLED, VBLAB and LED Badge Magic, or a FOSSASIA F055 advertisement. Verify the address before sending.

- Stored programs use the [FEE0/FEE1 badge protocol](https://github.com/fossasia/badgemagic-firmware/blob/master/BadgeBLE.md). Larger transfers can take over a minute. Keep the badge nearby.
- If the badge explicitly shows a [four-digit PIN](https://github.com/fossasia/badgemagic-firmware/blob/master/src/BLEsecurity.md), enter it for that connection. Dotwave sends it once on compatible FOSSASIA badges. Leave it blank on standard badges.
- Live display requires the optional F055 streaming service with F056 notifications and F057 writes. Each 44 × 11 frame needs an ATT MTU of at least 92 bytes for a single write. Dotwave waits for each acknowledgement. It exits live mode after 15 seconds without a frame and attempts to restore playback when the window closes. Live mode never falls back to writing a stored program. The app has no firmware flashing feature.

## Build and verify a Linux archive

From a source checkout with the editor built, run

```sh
python3 -m unittest discover -s linux -v
python3 linux/smoke.py
python3 linux/smoke.py --editor dist
python3 linux/smoke_draft.py
python3 linux/smoke_transfer.py
python3 linux/smoke_package.py
./dotwave --package
```

The tests use simulated badge I/O. The smoke check runs the real Qt WebEngine and WebChannel offscreen with a temporary local page and profile. The second smoke check loads the actual editor bundle in an isolated profile. The archive at `build/dotwave-linux.tar.gz` includes the application, built editor, notices, this guide and the optional USB rule. It needs the system runtime packages above. Extract it and run `./dotwave-linux/dotwave`.

The draft test starts three isolated desktop processes. It closes the editor immediately after typing in the message and Long text fields, then checks the drafts and a named project after relaunch.

For a separate Bluetooth integration check, run `python3 linux/smoke_bluez.py` with dbus-python and dbus-daemon installed. It runs Gio's device discovery, sends a test PIN and a stored program in 16-byte writes, then opens a live session and confirms the status notifications. A test service on a private D-Bus daemon handles every call. No badge or adapter is required.

The transfer check opens the built editor with an empty temporary Qt profile. It uses the real WebChannel bridge, native worker, HID identification and packet writer. A test-only in-memory device records the USB reports. The test scans, exports the demo binary, injects a short write, cancels after seeing progress, then retries and compares the transferred bytes with the export. It never opens a host hidraw device or connects to Bluetooth. Pass `--editor /path/to/dist` to check a different build that uses the same demo.

The package check builds a separate archive in a temporary directory, extracts it, installs it under a temporary desktop profile and repeats the transfer check using the installed Python modules and web assets. If `desktop-file-validate` is available, the test also checks the menu entry.
