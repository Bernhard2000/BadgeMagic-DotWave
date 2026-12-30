# Dotwave on Linux

Run `./dotwave` from the extracted `dotwave-linux` directory. The editor runs offline and opens its own window. Use your regular desktop account. No administrator privileges are needed to design, preview, import or export.

## Requirements

Use Python 3.10 or later with PyQt6, Qt WebEngine and Qt WebChannel. Bluetooth uses BlueZ and Python GObject with Gio. Normal USB transfers use the kernel's hidraw driver directly. The optional firmware installer also needs [libusb 1.0.23 or later](https://libusb.sourceforge.io/api-1.0/group__libusb__dev.html) and the bundled adapter for your CPU architecture.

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

Cancellation prevents further reports. A USB report already in progress can finish before Linux returns control to the app. Dotwave checks the 30-second USB and 480-second Bluetooth transfer deadlines before and after each packet.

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

- Stored programs use the [FEE0/FEE1 badge protocol](https://github.com/fossasia/badgemagic-firmware/blob/master/BadgeBLE.md). Larger transfers can take several minutes. Keep the badge nearby.
- If the badge explicitly shows a [four-digit PIN](https://github.com/fossasia/badgemagic-firmware/blob/master/src/BLEsecurity.md), enter it for that connection. Dotwave sends it once on compatible FOSSASIA badges. Leave it blank on standard badges.
- Live display requires the optional F055 streaming service with F057 writes. BlueZ sends a 44 × 11 frame in parts if it exceeds the negotiated MTU, which is 64 bytes in FOSSASIA v0.2. This firmware also asks for 100 to 200 ms between radio events, and BlueZ applies that. One frame then takes more than a second. A show skips frames to keep the right time, so expect a countdown to miss seconds. Android is faster. The [newer bundled firmware](firmware.md#decide-whether-to-update) takes a frame in one part and asks for 7.5 to 15 ms, so a frame takes about 30 ms. BlueZ may need a second connection to pick that up. Live mode never falls back to writing a stored program or installing firmware.

## Keep a show running in the background

The New Year show and the other live displays run in their own player. Close the window and the show continues with an icon in the system tray. Click it to return, or stop the show from its menu. Starting Dotwave again brings back the running window. On desktops without a tray, the window minimizes instead of closing.

The player asks logind to prevent sleep while a show runs, including when a laptop lid closes. If your system refuses that, keep the lid open. If the badge goes out of range, the player reconnects and continues at the current second. A long text waits instead and continues at the same column. Its tray menu also has **Pause**. Games end with their dialog, and any other live session ends after 15 seconds without a frame.

## Identify the installed firmware

Use **Firmware** with the badge connected normally, or run `./dotwave --diagnose`. Both read USB descriptors without opening a device for writing. The normal badge ID is `0416:5020`.

- `wch.cn CH583` suggests stock firmware. Without a reported version, Dotwave cannot identify the exact build. The product string alone cannot tell you the chip or board revision.
- `FOSSASIA` or `LED Badge Magic` suggests open firmware. Dotwave displays the version after `fw:` when present, for example `v0.2-0-g8`. It does not expose the full serial number.
- In ISP mode the badge runs its USB bootloader. The bootloader revision is separate from the installed application version.

To check over Bluetooth, open **Firmware → Read a Bluetooth version**, choose **Scan Bluetooth**, select the badge and click **Read version**. Dotwave reads the [Firmware Revision String](https://github.com/fossasia/badgemagic-firmware/blob/master/src/ble/profile/devinfo.c) (`2A26`) from the Device Information service (`180A`). It does not pair, send a PIN or write any badge data. A connection opened for the check is closed afterwards. An existing connection stays open. Some badges omit this optional service, restrict access or report an unreadable value. In that case try the USB check. A missing version alone does not identify the firmware family.

## Install the optional open firmware

**Installation erases the current firmware and may make the badge unusable.** Dotwave cannot back up or restore the original firmware. If you only want to change the displayed messages, use a normal USB or Bluetooth transfer.

There is no verified USB-only first install on either known stock build with the case closed. Reconnecting USB leaves the battery powering the chip. For a [later update with working FOSSASIA firmware](https://github.com/fossasia/badgemagic-firmware#updating), connect USB and hold the physical KEY2 button (PB22) until a single dot lights up. Release it and look for the WCH bootloader. Do not drain the battery or short any components.

1. Check the [board identification guide](https://github.com/fossasia/badgemagic-firmware/blob/master/CH582.md) before selecting an image. Match the connector, generation, key count and, where applicable, the KEY2 position. Stop if uncertain. Dotwave only offers the seven full [FOSSASIA v0.2 release images](https://github.com/fossasia/badgemagic-firmware/releases/tag/release-0.2) embedded in the native installer. A message-program `.bin` is never an installation image.
2. Keep the computer powered, awake and connected throughout the install. Stop any live display and disconnect other WCH bootloaders. Review the risk acknowledgements and prepare the selection before connecting in ISP mode. The bootloader can time out in about ten seconds. Follow the [FOSSASIA ISP instructions](https://github.com/fossasia/badgemagic-firmware#installation) for your hardware.
3. Connect only this badge. A normal `0416:5020` badge alongside a `4348:55e0` bootloader blocks both checking and installation. A locked bootloader needs read/write access to its specific `/dev/bus/usb` node. The normal hidraw rule does not cover it. **Bootloader guide → Linux bootloader access** offers an optional permanent rule for future connections. Review it before running it.

```sh
echo 'SUBSYSTEM=="usb", ATTR{idVendor}=="4348", ATTR{idProduct}=="55e0", TAG+="uaccess"' | sudo tee /etc/udev/rules.d/71-dotwave-bootloader.rules && sudo udevadm control --reload-rules
```

   For a single connection, review the command shown for the detected device and run it in a terminal instead. It uses `sudo` and `setfacl` from the `acl` package and checks the USB IDs, port, attachment and device numbers first. Dotwave never runs it. If the badge reconnects, scan again and use the new command. Do not run Dotwave as root.
4. **Bootloader guide** checks the chip, bootloader, settings marker and, for the stock build B marker, the board record. This does not erase, program or reset the badge. Every installation repeats the check before changing configuration. A build B marker requires a valid record for board `0x01`. Other markers cannot establish a display size. Settings may be stale and cannot confirm the wiring.
5. Check the exact variant, type `FLASH` and choose Install. Recheck the target and variant in the Linux confirmation dialog. **No** is the default. The installer requires a CH582 with bootloader `02.40` and verifies the bundled image before resetting the chip configuration and writing firmware. Dotwave requests a system sleep inhibitor from logind when available and warns if that fails. Once approved, installation cannot be cancelled. Leave the badge connected until verification finishes.
6. Reconnect normally and check the reported firmware. A reset can disconnect the USB interface before the final acknowledgement. If installation failed after writing began, the badge may need recovery in ISP mode. Review the error and board choice before attempting another install. Dotwave never retries automatically.

An editor-only build can still identify normal badges and send messages. To include the installer when building from source, install Rust with Cargo and run `python3 scripts/firmware.py --platform linux` followed by `npm run build` before `./dotwave --package` or `./dotwave --install`. This build step fetches and verifies the release images. The editor itself runs offline. Both commands include `build/native/linux/libdotwave_isp.so` when available. Installing an editor-only update removes an older installed adapter.

## Build and verify a Linux archive

From a source checkout with the editor built, run

```sh
python3 -m unittest discover -s linux -v
python3 linux/smoke.py
python3 linux/smoke.py --editor dist
python3 linux/smoke_draft.py
python3 linux/smoke_transfer.py
python3 linux/smoke_firmware.py
python3 linux/smoke_show.py
# With the optional native adapter built
python3 linux/smoke_install.py
python3 linux/smoke_package.py
./dotwave --package
```

The tests use simulated badge I/O. The smoke check runs the real Qt WebEngine and WebChannel offscreen with a temporary local page and profile. The second smoke check loads the actual editor bundle in an isolated profile. The archive at `build/dotwave-linux.tar.gz` includes the application, built editor, notices, this guide and the optional USB rule. It needs the system runtime packages above. Extract it and run `./dotwave-linux/dotwave`.

The draft test starts three isolated desktop processes. It closes the editor immediately after typing in the message and Long text fields, then checks the drafts and a named project after relaunch.

For a separate Bluetooth integration check, run `python3 linux/smoke_bluez.py` with dbus-python and dbus-daemon installed. It runs Gio's device discovery, checks a read-only firmware query in its own connection, sends a test PIN and a stored program in 16-byte writes, then opens a live session and sends a frame. A test service on a private D-Bus daemon handles every call. No badge or adapter is required.

The transfer check opens the built editor with an empty temporary Qt profile. It uses the real WebChannel bridge, native worker, HID identification and packet writer. A test-only in-memory device records the USB reports. The test scans, exports the demo binary, injects a short write, cancels after seeing progress, then retries and compares the transferred bytes with the export. It never opens a host hidraw device or connects to Bluetooth. Pass `--editor /path/to/dist` to check a different build that uses the same demo.

The firmware check exercises the real Qt bridge and native confirmation dialog with simulated Bluetooth, USB and installer calls. It checks refusal, progress, closing the window, competing operations and cleanup. The Python suite also tests the real native adapter when built, using simulated identification, configuration and marker responses. No physical badge is used.

The package check verifies the optional adapter layout and an editor-only update. It builds a separate archive in a temporary directory, extracts it, installs it under a temporary desktop profile and repeats the transfer check using the installed Python modules and web assets. If `desktop-file-validate` is available, the test also checks the menu entry.
