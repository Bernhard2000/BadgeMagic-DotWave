# Dotwave

Design, animate and write a **44 × 11 Badge Magic LED badge** on Linux or Android. Both apps work offline and use the same editor, pixel fonts, artwork, file formats and badge encoder. The native hosts handle USB, Bluetooth LE and file dialogs.

![Dotwave running on Linux with three messages and the LED preview](docs/screenshots/editor.png)

[Linux setup](docs/linux.md) · [Android setup](docs/android.md) · [Firmware](docs/firmware.md) · [Screenshots](docs/gallery.html) · [Native bridge and packets](docs/bridge.md)

## Get started

**Linux** — Extract `dotwave-linux.tar.gz` and run `./dotwave` in the extracted directory. The archive includes the compiled editor. Install Python 3.10+, PyQt6, Qt WebEngine and Qt WebChannel from your distribution. Bluetooth also needs BlueZ and Python GObject with Gio. Run `./dotwave --install` for an application menu entry. See the [package names and USB access instructions](docs/linux.md).

**Android** — Install `dotwave-android.apk` on Android 8 or later with an up-to-date System WebView. The personal build uses the local Android development key and disables debugging. The app has no Internet permission. For USB use a host-capable phone with a data cable or OTG adapter. See [Android permissions and camera capture](docs/android.md).

**From a source checkout** — With Node.js 22+ and npm installed, build the shared editor first.

```sh
npm ci
npm run build
./dotwave
```

These commands build the editor with USB and Bluetooth messaging and version checks. For the optional USB firmware installer, [build the native adapter](docs/firmware.md#build-from-source) before building the editor.

The first launch includes a greeting, a moonlit city animation and a second scroll. Change the message, select **Fit still** to try fitting a name on one screen, or choose **Scroll left**. Tap Play to preview it. On a phone, find playback settings under **Motion**. The project menu includes **Guide & shortcuts** and **Load demo**.

## New Year's Eve

![The New Year show in the live preview with its language, timing and animation choices](docs/screenshots/new-year.png)

Open **Live → New Year**. The badge counts down to midnight and shows the current time at least every 30 seconds until the last minute, which belongs to the countdown alone. In between it plays greetings, a world tour of places that reach midnight earlier, and animations you pick. Fireworks, wishes and the time follow after midnight. Texts are available in German, English or both, and **Other date** turns the show into a birthday or any other countdown.

**With live mode** (FOSSASIA open firmware) choose the badge and start the show. It keeps running while you use other apps, lock the phone or close the window. Android displays a notification with a stop button. Linux keeps an icon in the system tray. If the badge leaves Bluetooth range, the show returns at the right second as soon as the badge is back. **Rehearse midnight** jumps to the last 15 seconds. Try that on your own phone and badge before the party, because some phones stop background apps early.

**With stock firmware** there is no live mode. Choose **Create stored set**, send the six messages once, and use the badge button to select the countdown at 23:59:50.

**Live frames never write to flash.** They stay in the badge's memory. Both apps refuse anything but the three live commands during a show, and there is no fallback to repeated uploads. A stored transfer rewrites the flash once.

## Connect and send

1. Attach a USB data cable or put the badge in Bluetooth transfer mode. On Linux, `./dotwave --diagnose` checks the USB interface and write permission without sending anything. Add `--ble` to scan nearby badges.
2. Select the connection control next to **Send**. Check the device path or Bluetooth address. Linux looks for a compatible 64-byte HID interface at `0416:5020`, sometimes named `wch.cn CH583`. If it is locked, use **Copy command** in the [USB panel](docs/screenshots/usb.png) and run it in a terminal as your regular user. It checks the ID and grants temporary write access. Scan again. The optional [udev rule](linux/70-dotwave.rules) handles future connections.
3. On Android approve USB access when prompted. For wireless transfers, allow Nearby devices or the older Android Location permission. Enter a four-digit PIN only if the badge displays one.
4. Open **Send to badge**, check the messages and memory meter, then choose **Send now**. **Sending replaces all stored slots**, including when you choose **Only current**. The stock protocol has no supported read-back command. Keep a project file. A successful transfer confirms delivery to the transport. Check playback on the actual badge.

The editor enforces eight slots and 8 KiB for a stored program. A 64-byte header leaves 738 blocks of eight columns, or up to 5,904 columns for one scroll. The number of letters depends on glyph widths and spacing. Try **Frame layout → 44 columns** for FOSSASIA open firmware. The default 48-column layout includes padding used by many stock animations. LED color is a preview choice. Brightness is part of the stored program.

Some stock badges use an 8-bit block counter for each message. [Stock build B](https://github.com/fossasia/badgemagic-firmware#original-oem-firmware-builds) can truncate a message longer than 2,040 columns even if the program fits in 8 KiB. Dotwave warns before sending. In **Animate**, choose **Fit for stock** for up to 42 padded or 46 packed frames. Undo preserves the original loop.

## Check and update firmware

Open **Connect badge → Firmware** or **Project menu → Badge firmware**. The app can read USB details, request a Bluetooth firmware revision, and check the chip, stock settings marker and recorded board on a supported USB bootloader. The stock `wch.cn CH583` label alone identifies neither the exact build nor the silicon.

![Dotwave identifies a connected USB badge and displays the separate optional update](docs/screenshots/firmware.png)

**Flashing is optional and can permanently disable the wrong board.** Dotwave includes standalone [FOSSASIA v0.2 images](https://github.com/fossasia/badgemagic-firmware/releases/tag/release-0.2) and a [newer development build](docs/firmware.md#decide-whether-to-update) with a steadier display, for supported 44 × 11 CH582M hardware. Check the physical board and wiring first. The installer requires the CH582 USB bootloader revision 02.40, a matching bundled image and two-stage confirmation. It checks the firmware after programming. There is no automatic backup or rollback.

**Can I keep the case closed?** There is no verified USB-only first install for the known stock builds. The battery keeps the chip powered when you reconnect USB. If FOSSASIA firmware is already working, connect a data cable and hold the physical KEY2 button until one dot lights up. **Bootloader guide** in Dotwave watches for the USB bootloader and runs a read-only check. [See the evidence, installation steps and recovery limits](docs/firmware.md#can-it-be-flashed-over-usb-without-opening-the-case).

## Make art and animations

- **Text** offers four pixel fonts, spacing, baseline, inline clipart, emoji and warnings for unsupported characters. Try `BYE :bee:   :coffee: BREAK`. Selecting a custom stamp embeds its pixels in the text, so deleting the original does not break the message.
- **Draw** supports pen, eraser, lines, rectangles, ellipses, fill, move and stamps. Mirror strokes, change brush size, zoom, pan, flip, center, shift or invert. Drawing on text makes a pixel copy of the first screen when a slot is free. The **Text** tool on artwork can add or cut lettering on one frame or every frame.
- **Animate** lets you scrub, duplicate, reorder and edit frames. Onion skin shows the previous frame. Reverse a loop, make a ping-pong sequence, generate a motion preset or turn text into pages. **Fit to memory** reduces an oversized animation to the remaining space. Undo restores the original.
- **Clipart** includes 431 still icons in 32 categories and 42 original animated scenes. The first quick picks are coffee, beer, radiation, Wi-Fi, fish, chicken, bee and Pepe. Search, favorite, insert in text, stamp, or make a separate message. **Customize** pins up to eight quick picks in your order. Free places fill with the designs you use most, and the symbols below the text field follow the same list.
- **Templates** has 26 finished messages in English and German, from name badges to birthdays. Fill in your words, or let **Surprise me** combine text, art and motion.
- **Motion presets** turn a text or drawing into a loop, among them typewriter, explode, rain, fire, roll and blinds.
- **Live display** offers the New Year show, a clock, countdown, two-team scoreboard, playlist and eight visuals such as fire, falling code and the Game of Life. Save a frame or loop as a regular message, or broadcast it over compatible Bluetooth firmware.
- **Play** has Snake, Pong and Jump, dice, a coin, an oracle and a name draw. They run in the preview and, with live mode, on the badge.

| What you want to move | Where to find it |
| --- | --- |
| Everything on this device | Saved projects → Back up all / Restore backup |
| One project with editable text and settings | Project menu → Export file / Open file, `.dotwave.json` |
| A reusable pack | Clipart → Save pack / Import, `.art.json` |
| An image, animation or grid | Clipart → Import for PNG, JPEG, WebP, GIF, 44/48-column strips or Badge Magic JSON. Use the Android camera button for a new photo. |
| A drawing or loop | Export artwork for PNG, SVG, GIF, 44/48-column PNG strip, JSON grid or a Dotwave clip |
| The exact program before transport padding | Send to badge → Binary, `.bin` for inspection or compatible external tools |
| A long source document | Long text → Open .txt / Save source as text |

Use the import preview to crop, scale, adjust the threshold, dither or invert an image before saving. 

**Saving.** The editor always keeps your working draft. **Ctrl S** stores it as a project on the device, and an orange dot marks unsaved changes. Each project keeps its last ten versions. Work you replace without saving stays under **Unsaved drafts**, and deleted projects stay in the trash for 30 days. **My art** is available in every project and can be grouped in collections. Long text has its own draft and bookmark. Use **Back up all** before clearing app data or uninstalling. Restoring merges the file with what is there and keeps newer work.

## Use the artwork outside the app

Extract `dotwave-clipart.zip` and open `index.html`. This offline catalogue has all 473 designs and 1,545 individual artwork files. Play or stop the loops, filter by category, or search for a word like `WLAN`. Enter a complete shortcut such as `:bee:` to match just that design. The editor uses the same search terms.

Each design includes a 44 × 11 PNG, SVG and Badge Magic JSON grid. The 42 scenes also include a looping GIF and two horizontal PNG strips with 44 or 48 columns per frame. The other three formats show the first frame. The catalogue shows amber previews. The files are monochrome. **Save Dotwave pack** downloads the entire collection as one editable file for import under **Clipart**.

## Read a book-length text

Open **Long text** and paste a document or load a UTF-8 file. Dotwave accepts up to 1,000,000 UTF-16 code units, lays out the text in LED columns and prefers word breaks. **Try a sample** loads a 9,504-character tour of the built-in icons. With default settings it has eight continuous sections. Sections for stored playback are [shorter](docs/screenshots/stock-reader.png). Stored transfers default to **Stock safe** at 2,040 columns per section. The reader keeps separate section sizes for continuous and stored playback and preserves the bookmark when switching. The preview, bookmark and speed controls work without a badge.

| Mode | What happens |
| --- | --- |
| Preview | Plays a continuous scroll on the computer or phone. |
| One section | Writes just the selected section over USB or Bluetooth. You choose when to advance. |
| USB queue | Sends each section in order, waiting an estimated playback time between uploads. Start with a short test. Increase **Time per section** if a line is cut short. There can be gaps, and every upload rewrites the badge's storage. Some models show charging while plugged in. |
| Live BLE | Sends 44-column frames without rewriting the program. Requires FOSSASIA F055 streaming support and F057 writes. Radio speed limits playback. With firmware v0.2, Linux needs more than a second per frame. Android requests a faster connection. The newer bundled firmware is faster on both. |

Keep the app in the foreground while reading a long text. In Preview and Live BLE, drag the timeline to seek within a section. **Stop** saves the current frame position. **Restart section** returns to the beginning. Stored transfers always start at a section boundary. Ordinary Bluetooth uploads use FEE0/FEE1. Availability of that service alone does not establish support for live frames. The reader never installs firmware or silently switches live playback to stored writes.

## Small scannable codes

Use **QR codes → Create**. **Micro QR M1** fits exactly 11 rows and holds one to five digits. **Rectangular QR** can fit short text or a compact URL. **Data Matrix** offers 8 × 18 and 8 × 32 symbols with space for a quiet margin. A standard QR needs at least 21 rows, so use its phone preview or PNG for longer values.

Dotwave checks the encoded image with an offline decoder before enabling **Add message**. This verifies the digital code. Glare, LED gaps, margins and scanner support still matter on a real badge. Try a still frame without blink or border, reduce brightness and try both polarities. **Read photo** opens a saved image or the Android system camera. If needed, use **Calibrate LED badge** and align the four handles with the full LED array. The [calibration example](docs/screenshots/reader.png) uses the editor's rendered LEDs as input.

## Examples, builds and tests

`npm run examples` generates the offline catalogue in `build/dotwave-clipart/` and four sample files in `build/`. Open `eight-little-scenes.dotwave.json` as a project, import `dotwave-clipart.art.json` as a library, or load `pixel-parade.txt` in Long text. The built-in library is already available without importing the pack. On Linux, preview the three-message demo with `./dotwave --inspect build/hello.bin`. The [terminal sender](docs/linux.md#check-or-send-a-binary-from-a-terminal) can also transfer a binary exported by either app.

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

The UI tests use Chromium. Set `CHROMIUM` to its executable or install Playwright's browser with `npx playwright install chromium`. The accelerated long-text test checks every USB section and live frame against one continuous rendering of an original 100,000+ character document. Its clock and badge are simulated. The [Linux test notes](docs/linux.md) explain the private D-Bus service and simulated USB checks. The [Android instructions](docs/android.md) cover the SDK, JDK and emulator. No automated test writes to a real badge.

**Physical USB test, 29 December 2026.** The Linux terminal sender wrote the 779-byte `hello.bin` demo once to a badge labelled `wch.cn CH583` (`0416:5020`) with write-only user access. Linux accepted all 13 HID reports, 832 bytes with padding. The [desktop editor found the badge ready afterward](docs/screenshots/usb-ready.png). The protocol provides no read-back of the stored messages. Visibility of the LEDs, physical Bluetooth playback and firmware installation on real hardware are unverified. The firmware tests exercise an in-memory bootloader.

`npm run package` builds both apps, runs the Android unit tests and lint, verifies the APK signature and alignment, and compares every packaged editor file and native installer against the build. It creates the Linux archive, personal APK, sample and clipart ZIPs and SHA-256 checksums in `build/`. With dependencies cached, use `npm run package -- --offline`. Add `--instrumentation` to also build the Android test APK.

Use `npm run dev` for a loopback-only browser preview. Hardware access needs a native host. The full editor can also be opened locally from `dist/index.html`. Press **?** for shortcuts. Use **Ctrl S** to save, **Ctrl P** for saved projects, **Ctrl Shift E** to export a file, **Ctrl Enter** to review a transfer and **[** or **]** to step through frames.

## References

Dotwave is an independent implementation for the [FOSSASIA Badge Magic](https://badgemagic.fossasia.org/) family. Its packet and playback behavior follows the [USB uploader](https://github.com/fossasia/led-name-badge-ls32/blob/master/lednamebadge.py), [Bluetooth protocol](https://github.com/fossasia/badgemagic-firmware/blob/master/BadgeBLE.md) and [open firmware playback code](https://github.com/fossasia/badgemagic-firmware/blob/master/src/animation.c). See the [official app](https://github.com/fossasia/badgemagic-app) and [art repository](https://github.com/fossasia/badgemagic-art) for related formats.

See DENSO WAVE's [Micro QR](https://www.qrcode.com/en/codes/microqr.html) and [rMQR](https://www.qrcode.com/en/codes/rmqr.html) guides for symbol sizes. Dotwave generates codes with [bwip-js](https://github.com/metafloor/bwip-js) and reads them using [ZXing-C++](https://github.com/zxing-cpp/zxing-cpp) through WebAssembly. Bundled editor notices appear in **Guide & shortcuts → About Dotwave** and `dist/NOTICES.txt`.
