# Building and testing Dotwave

## Run from source

With Node.js 22+ and npm installed, build the shared editor first.

```sh
npm ci
npm run build
./dotwave
```

These commands build the editor with USB and Bluetooth messaging and version checks. For the optional USB firmware installer, [build the native adapter](firmware.md#build-from-source) before building the editor.

## Examples, builds and tests

`npm run examples` generates the offline catalogue in `build/dotwave-clipart/` and four sample files in `build/`. Open `eight-little-scenes.dotwave.json` as a project, import `dotwave-clipart.art.json` as a library, or load `pixel-parade.txt` in Long text. The built-in library is already available without importing the pack. On Linux, preview the three-message demo with `./dotwave --inspect build/hello.bin`. The [terminal sender](linux.md#check-or-send-a-binary-from-a-terminal) can also transfer a binary exported by either app.

```sh
# For a full package, install the native build tools described in docs/firmware.md.
npm run firmware
npm run test:firmware
npm run format:check
npm run verify
npm run test:long
python3 -m unittest discover -s linux -v
python3 linux/smoke.py --editor dist
python3 linux/smoke_draft.py
python3 linux/smoke_transfer.py
python3 linux/smoke_bluez.py
python3 linux/smoke_show.py
python3 linux/smoke_firmware.py
python3 linux/smoke_install.py
python3 linux/smoke_package.py
npm run package
(cd build && sha256sum -c SHA256SUMS)
```

The UI tests use Chromium. Set `CHROMIUM` to its executable or install Playwright's browser with `npx playwright install chromium`. The accelerated long-text test checks every USB section and live frame against one continuous rendering of an original 100,000+ character document. Its clock and badge are simulated. The [Linux test notes](linux.md) explain the private D-Bus service and simulated USB checks. The [Android instructions](android.md) cover the SDK, JDK and emulator. No automated test writes to a real badge.

`npm run package` builds both apps, runs the Android unit tests and lint, verifies the APK signature and alignment, and compares every packaged editor file and native installer against the build. It creates the Linux archive, personal APK, sample and clipart ZIPs and SHA-256 checksums in `build/`. With dependencies cached, use `npm run package -- --offline`. Add `--instrumentation` to also build the Android test APK.

Use `npm run dev` for a loopback-only browser preview. Hardware access needs a native host. The full editor can also be opened locally from `dist/index.html`.

## Tested on a real badge

Automated tests never write to a real badge. These things were tried by hand on one badge, a USB-C Gen 2 board with two buttons and KEY2 at the top.

| What | Result |
| --- | --- |
| Message over USB, stock firmware | On 29 December 2026 the Linux terminal sender wrote the 779-byte `hello.bin` demo. Linux accepted all 13 HID reports, 832 bytes with padding. The [editor found the badge ready afterward](screenshots/usb-ready.png). The protocol has no read-back. |
| Firmware installation | FOSSASIA v0.2 and improved builds, most recently `dotwave4`, were installed and run. |
| Live display over Bluetooth | Used from Linux and Android. With `dotwave4` and Linux, 650 frames took 25 seconds, typically 31 ms each and 142 ms at most. |
| New Year show | Alternating full and empty column pairs disturbed the reception and caused timeouts. Since the stripes moved by one column, the longest wait on Linux dropped from 2.6 to 0.3 seconds. |

Not tried on a badge yet are `dotwave5`, whose additional radio pause has only passed simulated tests, and the images for the other six board layouts.
