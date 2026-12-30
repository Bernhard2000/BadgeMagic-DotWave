# Dotwave on Android

Open `build/dotwave-android.apk` on an Android 8.0 or later phone with a current Android System WebView. Allow the file manager to install this app if prompted. You can also use `adb install -r build/dotwave-android.apk` when only the intended phone is attached.

The personal build has debugging disabled and uses the building machine's Android development key. It is intended for local installation. For updates, keep the same signing key. Export your work before uninstalling or switching keys. Use the separate release variant with your own private signing configuration for distribution.

The editor runs offline. You can design, preview, scan a QR image from your files and export projects without a badge. Android's system picker handles imports and exports. Save a copy of important projects before clearing app data or uninstalling.

## Use the phone's camera

Select **QR codes → Read photo → Take photo**. Hold the phone square to the badge, let it focus and try a lower badge brightness if adjacent dots blend together. If the reader needs help, turn on **Calibrate LED badge** and move the four handles to the outer corners of the entire 44 × 11 grid. You can also use the camera button in **Clipart** to crop and trace an object into a drawing.

Dotwave delegates capture to the [system camera](https://developer.android.com/media/camera/camera-intents). It requests no camera or storage permission. A [FileProvider](https://developer.android.com/reference/androidx/core/content/FileProvider) shares one temporary output URI for the shot. Dotwave revokes that grant when the camera returns. The file stays in private cache until the next capture or activity destruction. A new launch cleans up abandoned captures older than a day. Choose a saved image if the device has no camera app.

## Build and verify

Use Node.js with npm, JDK 17 or 21, Android SDK Platform 36 and Build Tools 36.0.0. Set `ANDROID_HOME` to your SDK directory or set `sdk.dir` in `android/local.properties`. From the repository root, run

```sh
npm ci
# Optional USB installer. Generate native libraries and notices before the editor.
python3 scripts/firmware.py --platform android
npm run build
cd android
./gradlew --max-workers=2 -PtestLocalApk :app:testLocalUnitTest :app:lintLocal :app:assembleLocal
```

The optional native build requires Python 3, Rust stable with the four Android targets (`aarch64-linux-android`, `armv7-linux-androideabi`, `i686-linux-android`, `x86_64-linux-android`) and Android NDK r29 on Linux. Set `ANDROID_NDK_HOME` if needed. The script checks the seven release images and builds `libdotwave_isp.so` for each ABI. Gradle picks up libraries under `build/native/android/`. In a clean checkout, omit the Python step for an editor-only build. USB and Bluetooth messaging and normal USB identification still work without the installer.

Rust strips the installer once. Gradle skips its own stripping step for this library so the APK contains the exact compiled bytes. The native build targets [16 KB page alignment](https://developer.android.com/guide/practices/page-sizes). Check the APK with `zipalign -c -P 16 -v 4 app-local.apk` from Android SDK Build Tools and inspect each library's `LOAD` segments with `readelf -lW`. Each alignment should be at least `0x4000`.

The APK is at `android/app/build/outputs/apk/local/app-local.apk` relative to the repository root. Rebuild the editor before rebuilding the APK whenever the shared source changes. The Gradle wrapper downloads its dependencies on the first build. The installed app has no Internet permission.

To build both platforms, use `npm run package` from the repository root after installing the dependencies. It verifies the APK signature, checks the manifest, compares packaged editor assets and writes `build/dotwave-android.apk`. With cached firmware, Cargo and Gradle dependencies you can use `npm run package -- --offline`.

For Android integration tests, run `./gradlew --max-workers=2 -PtestLocalApk :app:connectedLocalAndroidTest` from `android/` with only a disposable phone emulator connected. The tests edit a draft, rotate the screen with a dialog open, press Back, recreate the activity and check the restored draft. They also check Back navigation in the project menu and nested preview controls, offline WebView restrictions, native replies and cancellation of an intercepted document picker.

A persistence test saves a named project, edits the working draft and recreates the activity. It checks that both versions can be recovered, that opening a project can be undone and that deleting one copy removes it from the list.

The long-text test seeks into the second section, starts playback and pauses it. It recreates the activity while paused and checks that every LED in the restored preview matches the paused frame.

The camera test substitutes an activity monitor for the camera app. It writes a generated JPEG through the real private content URI, verifies QR decoding, cancels a retake and checks the art importer. Physical focusing, exposure and LED scan performance need a phone and badge.

On Android 10 or later, two more tests exercise the editor's file actions. One exports a project, edits the draft and reopens the export. The other verifies a digital QR scan with the bundled WebAssembly reader, saves a PNG and decodes that PNG through the photo picker. A test monitor supplies the picker decisions using temporary pending MediaStore documents. These tests cover the app's Android document intents, content streams and WebView file inputs. They do not operate the system picker's own screen or scan a physical display. Each test deletes its temporary document.

The unit tests cover payload bounds, packet order, cancellation, PIN formatting, live frames, Bluetooth acknowledgements and disconnects, USB firmware identification, target selection, release hashes and short transfers. The Android tests also check installer result handling and cancellation of native confirmation when the app leaves the screen.

With a matching native library, the Android tests probe an in-memory CH582 simulator, simulate a disconnect and run a complete installation against a byte array. The simulator compares each verification packet with the programmed bytes and accepts reset only after checking the entire padded image. The test checks progress across thousands of JNI exchanges. These tests never write to a physical badge.

## Connect a badge

- **USB** — Use a USB host capable phone and a data cable or OTG adapter. Scan for the `0416:5020` HID badge with a 64-byte interrupt OUT endpoint. Android asks for device access when you choose to send. If the badge disappears, reconnect it and scan again.
- **Bluetooth LE** — Turn on Bluetooth and put the badge in transfer mode. Allow Nearby devices on Android 12 or later. Android 8–11 requires Location permission for BLE scans and may also require the system Location switch. Check the address after the five-second scan. A badge can appear by name or by advertising the F055 service. Dotwave checks the actual GATT service before use.
- **Bluetooth firmware version** — Select a nearby badge from the latest scan and request its version. Dotwave opens a temporary connection, [reads one characteristic](https://developer.android.com/reference/android/bluetooth/BluetoothGatt#readCharacteristic(android.bluetooth.BluetoothGattCharacteristic)) in the Device Information service (`180A/2A26`) and closes the connection. It sends no PIN, writes no data and never requests pairing. If Android asks to pair, cancel. Some badges omit or protect the revision. Try USB identification if no readable version is available. The optional USB installer is unnecessary for this check.
- **PIN** — Only enter a code if your badge displays one. On compatible FOSSASIA badges, Dotwave sends those four digits once per connection. It does not retry a rejected code.
- **Stored program** — Sending replaces the badge's stored messages. Keep the app open and the badge connected. Large Bluetooth transfers can take over a minute. If interrupted, resend the full program. Check the display after completion. Transfer progress measures acknowledged packets, not playback.
- **Live display** — This requires F055, F056 status notifications and F057 writes. Frames longer than the negotiated MTU go out in parts. Each command waits for its write response, and an error reported on F056 ends the session. Dotwave attempts to leave live mode on stop. Games and long text also stop when the activity leaves the screen or after 15 seconds without a frame. The New Year show and other live displays continue in the background. An unsupported badge returns an error. Live mode never writes a replacement program.

### Shows in the background

A show runs in a foreground service of the type for connected devices, with a notification that has a **Stop** button. It continues with the screen off, with other apps in front and after you swipe Dotwave away from the recent apps. The service keeps the processor awake, but not the screen. If the badge goes out of range, it reconnects and continues at the current second.

Allow notifications so you can see and stop the show. Some manufacturers end background apps anyway. If that happens, set the battery use of Dotwave to **Unrestricted** in the Android settings and rehearse with the screen off for a few minutes.

See the [FOSSASIA BLE protocol](https://github.com/fossasia/badgemagic-firmware/blob/master/BadgeBLE.md) and [Dotwave host contract](bridge.md) for packet details.

## Check or replace firmware over USB

Normal USB identification works without entering ISP mode. A scan reads USB descriptors without requesting permission. A `wch.cn CH583` name suggests stock firmware with an unknown version. FOSSASIA or LED Badge Magic suggests open firmware. With one normal badge attached, you can grant [Android USB access](https://developer.android.com/reference/android/hardware/usb/UsbDevice#getSerialNumber()) to check the version in the [open firmware serial](https://github.com/fossasia/badgemagic-firmware/blob/master/src/usb/dev.c). Dotwave returns only a recognized version tag to the editor. These hints cannot establish board compatibility.

**A wrong image can permanently disable the badge.** Check the chip, 44 × 11 display, board generation, connector and button layout against the [FOSSASIA release notes](https://github.com/fossasia/badgemagic-firmware/releases/tag/release-0.2) before continuing. Restoring the original firmware may be impossible. If the board is uncertain, stop after identification.

There is [no verified USB-only first install with the case closed](firmware.md#can-it-be-flashed-over-usb-without-opening-the-case) on the known stock builds. With working FOSSASIA firmware, connect the badge to the phone in USB host mode. Hold the physical KEY2 button (PB22) until one dot lights up, then release it. Expect a separate Android permission prompt for the bootloader. Approving USB access alone never starts an update.

The optional installer uses only the bundled standalone images. It requires a single WCH ISP device (`4348:55e0`), no normal USB badge alongside it, Android permission and the expected bulk endpoints. **Bootloader guide** runs a read-only check as soon as the bootloader appears. Installation repeats the check on the current connection before writing. It requires CH582 bootloader 02.40 and, if the stock build B marker is present, a valid board `0x01` record. After confirming the variant and typing `FLASH` in the editor, review the separate Android confirmation. Cancel has keyboard focus. Leaving the app before accepting dismisses that confirmation.

Once accepted, keep the app in front and the data cable connected until verification finishes. Dotwave keeps the screen awake and blocks Back during installation. It cannot prevent Android from terminating the app. There is no cancellation or automatic retry. If installation is interrupted, check the error and re-enter ISP mode for recovery before trying again. See the [firmware host contract](firmware-bridge.md) for the USB and verification checks.

## Transport notes

The USB writer follows the raw endpoint path in [FOSSASIA's uploader](https://github.com/fossasia/led-name-badge-ls32/blob/master/lednamebadge.py#L877-L898). It waits 100 ms before each 64-byte report and sends no extra HIDAPI report ID. Android requires asynchronous [UsbRequest](https://developer.android.com/reference/android/hardware/usb/UsbRequest) operations for interrupt endpoints. Dotwave waits for completion and checks the byte count before advancing.

The Bluetooth writer distinguishes [service and write callbacks from MTU changes](https://developer.android.com/reference/android/bluetooth/BluetoothGattCallback#onMtuChanged(android.bluetooth.BluetoothGatt,int,int)). An MTU update can arrive during connection setup. Live display [requests a larger MTU](https://developer.android.com/reference/android/bluetooth/BluetoothGatt#requestMtu(int)) before sending a frame, but works with any answer. FOSSASIA v0.2 grants 64, so Android sends each 89-byte frame as a GATT long write. It can also overwrite its own F056 notification before sending it. A missing status therefore does not end the session, while a reported error does. Dotwave asks for a [high connection priority](https://developer.android.com/reference/android/bluetooth/BluetoothGatt#requestConnectionPriority(int)) because a frame needs several radio events.

The Bluetooth version check allows 12 seconds to connect, 10 seconds for discovery and 5 seconds for the read. It accepts short version tags such as `v0.2-0-g8e11ff4`, removes the USB-C board prefix `(C)` and rejects arbitrary text and embedded fields. The Android tests use in-memory services and both [characteristic read callbacks](https://developer.android.com/reference/android/bluetooth/BluetoothGattCallback). They check missing and protected characteristics without enabling Bluetooth.
