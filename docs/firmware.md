# Badge firmware

**You can edit and send messages without replacing the firmware.** The optional installer is for people who have verified the hardware and want the features of the FOSSASIA firmware, including the F055 live display service. Dotwave can install a complete, bundled FOSSASIA image from either Linux or Android over USB. Bluetooth supports messages, live display on compatible firmware, and version checks.

## Find out what is running

Open **Connect badge → Firmware** or **Project menu → Badge firmware**. A scan alone does not write to the badge, enter the bootloader, or start an update.

| What you can check | What the result means |
| --- | --- |
| Normal USB | A `wch.cn CH583` product name suggests stock firmware. A FOSSASIA or LED Badge Magic identifier suggests open firmware. Dotwave shows the version following `fw:` if the device supplies one. Android may need a separate tap on **Read USB version** to grant access. |
| **Read a Bluetooth version** | Enable transfer mode, scan, select the badge and choose **Read version**. This asks for the standard Firmware Revision String at 180A/2A26. Some badges omit it or restrict access. Dotwave sends no PIN, program or live command for this check. |
| **Start the bootloader** | Dotwave waits for the USB bootloader and runs a read-only check as soon as it appears. The check reads the chip, the bootloader revision and the first four bytes of data flash. On stock build B it also reads the four bytes at `0x300`, where that build stores its board number. It issues no erase, program, configuration change or restart. |
| Bootloader revision | A number such as `02.40` identifies the WCH bootloader. The installed badge application has its own version. |

On units with untouched factory settings, four FF bytes suggest stock build A and `57 41 4e 00` suggests build B. An erased or previously updated badge can give a misleading result. Do this check **before** changing the firmware. Build B records the board it was made for, and only board number `0x01` belongs to a 44 × 11 display. Dotwave refuses to continue with any other recorded number. A missing number proves nothing. No check can determine the button wiring. [FOSSASIA documents both stock builds and their limitations](https://github.com/fossasia/badgemagic-firmware#original-oem-firmware-builds).

The physical USB test unit reported `0416:5020`, `wch.cn CH583`, device revision `0000` and no serial string. Its device, configuration and HID report descriptors and manufacturer and product strings matched both of the documented stock reference images. This leaves the exact stock build unresolved. The [open firmware uses a different USB identity string and advertises a version](https://github.com/fossasia/badgemagic-firmware/blob/release-0.2/src/usb/dev.c). A successful message transfer does not identify a firmware version.


## Known problems in v0.2

- **Flicker and uneven scrolling.** The display refreshes about 45 times per second, and lower brightness levels leave the LEDs off for most of each pass. FOSSASIA [raised this to 80](https://github.com/fossasia/badgemagic-firmware/commit/2efc40228f367338ac3d749d8ba49b618f1a47ea) after the release.
- **Bluetooth uploads are refused** until the badge receives a code. Dotwave handles this. Other apps can fail with error 14.
- **Slow Bluetooth.** Live frames need several radio events each. See the notes for [Linux](linux.md#connect-over-bluetooth) and [Android](android.md).

## Can it be flashed over USB without opening the case?

**For later updates, yes. For the first install, probably not.** The CH582 checks its boot button, KEY2, only when it gets power. A connected battery keeps the chip powered, so plugging in USB is not a fresh start. Stock firmware offers no known command or button press for the bootloader.

| Way | Case | What is known |
| --- | --- | --- |
| Hold KEY2 for a few seconds with open firmware installed | Closed | Documented. The bootloader appears for about ten seconds. |
| Hold KEY2 while plugging in USB, stock firmware, charged battery | Closed | [Reported not to work](https://github.com/NickoScope/LED-Badge-CH582M) with a live battery. Trying changes nothing on the badge. |
| The same with a completely empty battery | Closed | Plausible. A drained badge has been [reported to behave as if its battery was disconnected](https://github.com/fossasia/badgemagic-firmware/issues/80). We found no report of a first install this way. Deep discharge wears the battery. |
| Disconnect the battery, hold KEY2, plug in USB | Open | [Documented by FOSSASIA](https://github.com/fossasia/badgemagic-firmware#installation). |
| Briefly short capacitor C3 while USB is connected and KEY2 is held | Open | Documented by FOSSASIA for soldered batteries. Only for people used to working on electronics. |

A closed-case method for stock firmware has been an [open question since 2024](https://github.com/fossasia/badgemagic-firmware/issues/38). A reset button on the board [does not start the bootloader](https://github.com/fossasia/badgemagic-firmware/issues/65). Some boards have [swapped keys](https://github.com/fossasia/badgemagic-firmware/issues/215), so try the other button if KEY2 has no effect.

Open **Badge firmware → Start the bootloader** and work through the list. On Linux, first run the command shown there once. It adds a rule for the bootloader, because ten seconds are too short to type a password.

## Keep a copy of the stock firmware

Dotwave cannot back up the firmware. FOSSASIA's [`oem-dump`](https://github.com/fossasia/badgemagic-firmware/tree/master/tools/oem-dump) tool can read it from a CH582 with bootloader `02.40`, together with the settings. Its script needs Python with `pyusb` and does not erase or program the code flash. Run it before the first install and keep the files. They contain the unique ID of your chip, so do not publish them.

## Decide whether to update

**An incompatible image can permanently disable the badge.** Use the [hardware guide](https://github.com/fossasia/badgemagic-firmware/blob/release-0.2/CH582.md) and [FOSSASIA installation notes](https://github.com/fossasia/badgemagic-firmware#installation). Verify the chip marking **CH582M**, 44 columns and 11 rows, connector, board generation, button count and wiring. Neither the USB name nor the Bluetooth name establishes compatibility. Stop if anything is uncertain.

![Example hardware selection with the hardware acknowledgment still unchecked](screenshots/firmware-board.png)

The seven bundled [v0.2 release images](https://github.com/fossasia/badgemagic-firmware/releases/tag/release-0.2) cover these layouts. The screenshot illustrates one selection. The correct variant for the test unit is unknown.

| Generation | Connector | Button options |
| --- | --- | --- |
| 1 | Micro-USB | Two or four |
| 2 | USB-C | Two with standard wiring, two with KEY2 at the top, or four |
| 3 | USB-C | Two or four |

Save your projects elsewhere first. The factory configuration is reset, the current firmware is replaced, and stored programs and settings may be lost. There is no built-in backup or rollback, so [keep a copy](#keep-a-copy-of-the-stock-firmware) first. The [upstream recovery notes](https://github.com/fossasia/badgemagic-firmware#restoring-the-original-firmware) describe limited board-specific options. A matching recovery image may not exist.

## Install from Linux or Android

1. **Prepare the image.** Choose **Prepare install**, match the board and inspect the filename, image size and SHA-256. Acknowledge the physical check, choose **Review**, read the warning, acknowledge the risk and type `FLASH`. This alone does nothing to the device.
2. **Prepare USB.** Use a reliable USB data cable, a charged host and, on Android, USB host support. Close other badge applications and disconnect other WCH bootloaders. Ordinary USB messaging permission does not carry over to the bootloader. See [Linux access](linux.md#install-the-optional-open-firmware) or [Android access](android.md#check-or-replace-firmware-over-usb). On Linux have a terminal ready if the bootloader requires a temporary access command.
3. **Enter ISP mode.** Use one of the [ways above](#can-it-be-flashed-over-usb-without-opening-the-case). Stop if you cannot safely disconnect the battery. A single illuminated LED indicates the short bootloader window of roughly ten seconds.
4. **Choose Install.** The button unlocks while Dotwave sees the bootloader. Review the device and exact image again in the native confirmation. Android may also prompt for USB access. The app checks for exactly one WCH ISP device with ID `4348:55e0`, the expected bulk endpoints and an unchanged attachment. If it times out, re-enter ISP mode. Connecting never triggers an automatic update.
5. **Leave the app open and the cable connected.** The installer checks the embedded bytes and chip identity, allows only a CH582 with bootloader `02.40`, resets the configuration, erases the required code sectors, writes the image and verifies every chunk. There is no cancellation or retry during programming. The installer asks the badge to restart only after verification passes.
6. **Check the running version.** A restart can interrupt its own USB reply. If needed, reconnect normally and choose **Check version**. Confirm that the display and buttons work. In the connection panel select **44 columns · packed** for animations. The open firmware normally advertises as LED Badge Magic.

If the update was interrupted, first check power, cable and hardware selection. When the bootloader is still accessible, re-enter ISP mode and reinstall the correct complete image. If the device is no longer detected or the board is uncertain, consult the hardware maintainer before continuing. Dotwave does not install arbitrary binaries, a stored message program, a dual-boot slot image or an OEM dump.

## Build from source

The ordinary editor and transports require no Rust or NDK. To include installation, use a Linux build host with Python 3.10+, Node.js 22+, npm, Git, a C compiler, pkg-config, libusb development files and stable Rust with Cargo. The native adapter uses the pinned [wchisp library](https://github.com/ch32-rs/wchisp/tree/f51b1ce729d1b3e85e3756ce41c1fb29f1a39dd8). On a clean checkout the first build fetches its dependencies and the [pinned catalogue](../firmware/catalog.json) of release assets. The installed apps work offline.

For Linux only, run the following from the repository root.

```sh
npm ci
npm run firmware -- --platform linux
npm run build
./dotwave --package
```

For Android, install the [Android build prerequisites](android.md#build-and-verify) plus NDK r29 on Linux x86-64. Set `ANDROID_HOME` and optionally `ANDROID_NDK_HOME`. Install the Rust targets for all four ABIs. The full packaging command builds both native hosts before producing the editor, so their third-party notices are included.

```sh
rustup target add --toolchain stable aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
npm ci
npm run package -- --instrumentation
(cd build && sha256sum -c SHA256SUMS)
```

Use `npm run firmware -- --platform android` and then `npm run build` for Android alone. For a cached build add `--offline` after the npm argument separator. The build checks the release checksum list against a pinned digest and verifies every file's name, size and digest. Rust checks the embedded bytes again at install time. These checks pin the chosen release. They do not prove that the selected board is compatible.

## Verify without a badge

```sh
npm run test:firmware
npm run verify
python3 -m unittest discover -s linux -v
python3 linux/smoke_firmware.py
python3 linux/smoke_install.py
```

The Rust suite programs and verifies all seven bundled images in memory. It injects wrong identities, malformed replies, mismatched images, USB errors and interrupted verification. The Linux smoke tests exercise Qt, WebChannel, the confirmation dialog, the compiled adapter and simulated USB. The Android instrumentation suite exercises the same adapter via JNI on a disposable emulator. The complete Linux test for the standard two-button USB-C Gen 2 image sent 6,789 simulated requests and verified 189,440 sector-padded bytes. Installation on a physical badge remains untested.

The [host contract](firmware-bridge.md) describes the interface. The generated `build/native/NOTICES.txt` lists upstream dependencies and license texts. The editor includes them in **Guide & shortcuts → About Dotwave** and in the packaged `dist/NOTICES.txt`.
