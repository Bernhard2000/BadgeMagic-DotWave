# Badge firmware

**You can edit and send messages without replacing the firmware.** The optional installer is for people who have verified the hardware and want the features of the FOSSASIA firmware, including the F055 live display service. Dotwave can install a complete, bundled FOSSASIA image from either Linux or Android over USB. Bluetooth supports messages, live display on compatible firmware, and version checks.

## Find out what is running

Open **Connect badge → Firmware** or **Project menu → Badge firmware**. A scan alone does not write to the badge, enter the bootloader, or start an update.

| What you can check | What the result means |
| --- | --- |
| Normal USB | A `wch.cn CH583` product name suggests stock firmware. A FOSSASIA or LED Badge Magic identifier suggests open firmware. Dotwave shows the version following `fw:` if the device supplies one. Android may need a separate tap on **Read USB version** to grant access. |
| **Read a Bluetooth version** | Enable transfer mode, scan, select the badge and choose **Read version**. This asks for the standard Firmware Revision String at 180A/2A26. Some badges omit it or restrict access. Dotwave sends no PIN, program or live command for this check. |
| **Bootloader guide** | Dotwave waits for the USB bootloader and runs a read-only check as soon as it appears. The check reads the chip, the bootloader revision and the first four bytes of data flash. For a build B marker it also reads the four bytes at `0x300`, where that build stores its board number. It issues no erase, program, configuration change or restart. |
| Bootloader revision | A number such as `02.40` identifies the WCH bootloader. The installed badge application has its own version. |

On units with untouched factory settings, four FF bytes suggest stock build A and `57 41 4e 00` suggests build B. Erased settings can look just like build A. Either marker can outlive the firmware that wrote it. [FOSSASIA documents the stock board records](https://github.com/fossasia/badgemagic-firmware#original-oem-firmware-builds).

Every installation repeats the check on the current USB connection **before the first configuration change**, including when you skip the guide. Failed reads stop installation. If the build B marker is present, Dotwave requires the complete record `01 00 00 aa`. Only board `0x01` is documented as 44 × 11. A different, missing or malformed build B record blocks the install. For build A, erased or unrecognized settings there is no reliable board number to check. **Always verify the hardware yourself.** Even a matching record cannot establish the exact revision or button wiring.


## Known problems in v0.2

- **Flicker and uneven scrolling** ([illustrated explanation](display-jitter.html)). The display refreshes about 45 times per second, and lower brightness levels leave the LEDs off for most of each pass. Scroll steps run on a separate clock and can change the picture in the middle of a pass, so some steps stay visible longer than others. The brightness of an LED also depends on how many others are lit in its column pair, which changes with every step. FOSSASIA [raised the rate to 80](https://github.com/fossasia/badgemagic-firmware/commit/2efc40228f367338ac3d749d8ba49b618f1a47ea) after the release, which helps only a little. No setting or command changes it in v0.2. Install the newer bundled version to fix it.
- **Bluetooth uploads are refused** until the badge receives a code. Dotwave handles this. Other apps can fail with error 14.
- **Slow Bluetooth.** Live frames need several radio events each, and the firmware asks for 100 to 200 ms between them. See the notes for [Linux](linux.md#connect-over-bluetooth) and [Android](android.md).

## Can it be flashed over USB without opening the case?

**Stock badge, first install.** No safe, repeatable USB-only entry method was verified for either published factory build. The [CH582 boot notes](https://github.com/fossasia/badgemagic-firmware/blob/master/CH582.md#bootloader) explain why. The chip samples the physical boot button (PB22) at power-up. The battery keeps it powered when you reconnect USB. Turning the display off or resetting the USB connection does not establish a fresh power-up. If keeping the case closed matters, keep the stock firmware and use ordinary message transfers.

**Working FOSSASIA firmware, later update.** Connect a USB data cable, hold the physical KEY2 button for about 2–3 seconds until one dot lights up, then release it. Look for the WCH bootloader `4348:55e0` within roughly ten seconds. The [open firmware implements this long press](https://github.com/fossasia/badgemagic-firmware/blob/release-0.2/src/main.c#L298-L308) on [PB22 even if the buttons are swapped](https://github.com/fossasia/badgemagic-firmware/blob/release-0.2/src/button.h#L29-L35). The button is near USB on many boards and [at the other end on some USB-C revisions](https://github.com/fossasia/badgemagic-firmware/issues/215). If the badge stays in ordinary HID mode, stop. A single dot alone is insufficient to identify an installation target.

The [documented first install](https://github.com/fossasia/badgemagic-firmware#installation) involves opening the case, checking the board and getting a true power cycle with KEY2 held. The battery-disconnection method requires the battery to be safely disconnected before USB supplies power. Stop if that requires work you are unfamiliar with. Do not short live components or deliberately run the battery flat.

### What was checked

| Evidence | Observation | Implication |
| --- | --- | --- |
| Physical test unit, cached Linux USB descriptors | `0416:5020`, `wch.cn CH583`, device revision `0000`, no serial string. One HID interface with 64-byte interrupt IN and OUT reports, no HID Feature report, USB DFU or serial interface. | The badge is in message mode. WCH ISP has a different USB ID and **bulk** endpoints. A product name alone cannot identify the chip, board or safe image. |
| [Both published stock images](https://github.com/fossasia/badgemagic-firmware#restoring-the-original-firmware), inspected offline | Set 2, build A (200,704 bytes) and set 1, build B (217,088 bytes) matched the published SHA-256 digests. Both match the test unit’s device, configuration and HID report descriptors and manufacturer and product strings. | The live build remains unknown. The [open firmware advertises different strings and a version](https://github.com/fossasia/badgemagic-firmware/blob/release-0.2/src/usb/dev.c). |
| USB behavior of the two reference images | No intentional bootloader handoff was found in the USB control, normal message upload, upload completion or USB bus reset handling. | No supported cable-only switch was found. This does not exclude other factory revisions. No test commands, upload or reset were sent to the test unit during this investigation. |
| USB programming examples | [LeSun’s PC guide](https://www.lesun-led.com/user-manual) describes programming messages. The [40C3 Rust workshop](https://badgemagic-rs.wv2.ch/step-2.html) calls its first transfer a flash. Its [library sends a message list](https://github.com/fossasia/badgemagic-rs#usage). | These examples change the content displayed by the existing firmware. They provide no first-install sequence. |
| Owner reports | The [successful long press](https://github.com/fossasia/badgemagic-firmware/issues/38#issuecomment-3725802895) was on open firmware. The [battery report](https://github.com/fossasia/badgemagic-firmware/issues/80#issuecomment-2721624747) concerned recovery after an earlier flash. A [reset switch](https://github.com/fossasia/badgemagic-firmware/issues/65#issuecomment-3239239080) did not establish ISP entry. | None demonstrates a first install on an intact, battery-powered stock badge. |
| [Dual-slot over-the-air updates](https://github.com/fossasia/badgemagic-firmware/blob/release-0.2/bootloader/README.md#factory-provisioning-one-time-per-new-badge) | That layout needs prior provisioning through ISP. Dotwave bundles only standalone images. | Bluetooth cannot bootstrap this update path from the known stock firmware. |

Use **Badge firmware → Bootloader guide** for a read-only check. See the [Linux guide with a stock badge](screenshots/firmware-helper.png) or the [Android guide with no badge attached](screenshots/android-firmware-helper.png). For installation, prepare the image and acknowledgements first, then enter the bootloader while the Review screen is open. Opening the guide does not switch the badge into ISP.

## Keep a copy of the stock firmware

Dotwave cannot back up the firmware. FOSSASIA's [`oem-dump`](https://github.com/fossasia/badgemagic-firmware/tree/master/tools/oem-dump) tool can read it from a CH582 with bootloader `02.40`, together with the settings. Its script needs Python with `pyusb` and does not erase or program the code flash. Run it before the first install and keep the files. They contain the unique ID of your chip, so do not publish them.

## Decide whether to update

**An incompatible image can permanently disable the badge.** Use the [hardware guide](https://github.com/fossasia/badgemagic-firmware/blob/release-0.2/CH582.md) and [FOSSASIA installation notes](https://github.com/fossasia/badgemagic-firmware#installation). Verify the chip marking **CH582M**, 44 columns and 11 rows, connector, board generation, button count and wiring. Neither the USB name nor the Bluetooth name establishes compatibility. Stop if anything is uncertain.

![Example hardware selection with the hardware acknowledgment still unchecked](screenshots/firmware-board.png)

Dotwave bundles two versions, each with seven images for these layouts. The screenshot illustrates one selection.

| Generation | Connector | Button options |
| --- | --- | --- |
| 1 | Micro-USB | Two or four |
| 2 | USB-C | Two with standard wiring, two with KEY2 at the top, or four |
| 3 | USB-C | Two or four |

| Version | Source | Difference |
| --- | --- | --- |
| `v0.2-5-ge68f6f4-dotwave5` | [FOSSASIA source after v0.2](https://github.com/fossasia/badgemagic-firmware/tree/e68f6f4), 29 December 2026, with three Dotwave changes, [steady display](../firmware/patches/steady-display.patch), [fast live mode](../firmware/patches/fast-live-mode.patch) and [play after transfer](../firmware/patches/play-after-transfer.patch). **Not an official release** | Refreshes the display 360 times per second. Times scroll steps by whole passes and lights a column pair for longer the more LEDs it has, both like the stock firmware, so text scrolls evenly with steady brightness. Takes a live frame in one part and asks for 7.5 to 15 ms between radio events. Keeps the LEDs dark during each radio event while a device is connected, because switching them disturbs the reception. Accepts Bluetooth uploads without a code. Shows the security menu. Plays new messages right after a transfer over Bluetooth or USB instead of returning to the menu |
| `v0.2` | [Official release](https://github.com/fossasia/badgemagic-firmware/releases/tag/release-0.2) | See [known problems](#known-problems-in-v02) |

Save your projects elsewhere first. The factory configuration is reset, the current firmware is replaced, and stored programs and settings may be lost. There is no built-in backup or rollback, so [keep a copy](#keep-a-copy-of-the-stock-firmware) first. The [upstream recovery notes](https://github.com/fossasia/badgemagic-firmware#restoring-the-original-firmware) describe limited board-specific options. A matching recovery image may not exist.

## Install from Linux or Android

1. **Prepare the image.** Choose **Prepare install**, match the board, choose the version and inspect the filename, image size and SHA-256. Acknowledge the physical check, choose **Review**, read the warning, acknowledge the risk and type `FLASH`. This alone does nothing to the device.
2. **Prepare USB.** Use a reliable USB data cable, a charged host and, on Android, USB host support. Close other badge applications and disconnect other badges and WCH bootloaders. Dotwave blocks both checking and installation when a normal badge and a separate bootloader are present. Ordinary USB messaging permission does not carry over to the bootloader. See [Linux access](linux.md#install-the-optional-open-firmware) or [Android access](android.md#check-or-replace-firmware-over-usb). On Linux, **Bootloader guide → Linux bootloader access** offers an optional rule to prepare access in advance.
3. **Enter ISP mode.** Follow the [instructions for the firmware already on the badge](#can-it-be-flashed-over-usb-without-opening-the-case). The bootloader waits for roughly ten seconds when idle.
4. **Choose Install.** The button unlocks while Dotwave sees the bootloader. Review the device and exact image again in the native confirmation. Android may also prompt for USB access. The app checks for exactly one WCH ISP device with ID `4348:55e0`, the expected bulk endpoints and an unchanged attachment. If it times out, re-enter ISP mode. Connecting never triggers an automatic update.
5. **Leave the app open and the cable connected.** The installer checks the embedded bytes and chip identity, allows only a CH582 with bootloader `02.40`, resets the configuration, erases the required code sectors, writes the image and verifies every chunk. There is no cancellation or retry during programming. The installer asks the badge to restart only after verification passes.
6. **Check the running version.** A restart can interrupt its own USB reply. If needed, reconnect normally and choose **Check version**. Confirm that the display and buttons work. In the connection panel select **44 columns · packed** for animations. The open firmware normally advertises as LED Badge Magic.

If the update was interrupted, first check power, cable and hardware selection. When the bootloader is still accessible, re-enter ISP mode and reinstall the correct complete image. If the device is no longer detected or the board is uncertain, consult the hardware maintainer before continuing. Dotwave does not install arbitrary binaries, a stored message program, a dual-boot slot image or an OEM dump.

## Build from source

The ordinary editor and transports require no Rust or NDK. To include installation, use a Linux build host with Python 3.10+, Node.js 22+, npm, Git, a C compiler, pkg-config, libusb development files and stable Rust with Cargo. The native adapter uses the pinned [wchisp library](https://github.com/ch32-rs/wchisp/tree/f51b1ce729d1b3e85e3756ce41c1fb29f1a39dd8). On a clean checkout the first build fetches its dependencies and the v0.2 images from the [pinned catalogue](../firmware/catalog.json).

FOSSASIA has no download for the newer version. Build its images once with `python3 scripts/firmware_source.py` on Linux x86-64 with `curl`, `make` and Git. It fetches the compiler that FOSSASIA pins for its releases (330 MB), checks out the pinned commit, applies the patches, runs FOSSASIA's own release script and accepts only the digests in the catalogue. The installed apps work offline.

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

Use `npm run firmware -- --platform android` and then `npm run build` for Android alone. For a cached build add `--offline` after the npm argument separator. The build checks the release checksum list against a pinned digest and verifies every file's name, size and digest. Rust checks the embedded bytes again at install time. These checks pin the chosen versions. They do not prove that the selected board is compatible.

## Verify without a badge

```sh
npm run test:firmware
npm run verify
python3 -m unittest discover -s linux -v
python3 linux/smoke_firmware.py
python3 linux/smoke_install.py
```

The Rust suite programs and verifies all seven bundled images in memory. It injects wrong identities, changed boards, malformed records, mismatched images, USB errors and interrupted verification. The Linux smoke tests exercise Qt, WebChannel, the confirmation dialog, the compiled adapter and simulated USB. The Android instrumentation suite exercises the same adapter via JNI on a disposable emulator. The complete Linux test for the standard two-button USB-C Gen 2 image and a build B marker sent 6,791 simulated requests and verified 189,440 sector-padded bytes. Installation on a physical badge remains untested.

The [host contract](firmware-bridge.md) describes the interface. The generated `build/native/NOTICES.txt` lists upstream dependencies and license texts. The editor includes them in **Guide & shortcuts → About Dotwave** and in the packaged `dist/NOTICES.txt`.
