# Dotwave

**A studio for 44 × 11 LED badges on Linux and Android.** Write messages, draw, animate, run live shows over Bluetooth, and install a firmware with a steadier display. Everything works offline.

![Dotwave on Linux with three messages and the LED preview](docs/screenshots/editor.png)

[Get started](#get-started) · [User guide](docs/guide.md) · [Firmware](docs/firmware.md) · [Linux](docs/linux.md) · [Android](docs/android.md) · [Screenshots](docs/gallery.html)

## Features

<table>
<tr>
<td width="50%" valign="top">
<img src="docs/screenshots/new-year.png" alt="The New Year show with its language, timing and animation choices">
<h3>New Year show</h3>
Counts down to midnight with greetings, the current time, a world tour of time zones and fireworks. It works in German, English or both, and for any other date. It keeps running while the phone is locked and picks up at the right second if the badge was out of range.
</td>
<td width="50%" valign="top">
<img src="docs/screenshots/scores.png" alt="The live scoreboard for two teams">
<h3>Live display</h3>
Streams a clock, a countdown, a scoreboard, a playlist or one of eight visuals over Bluetooth. Live pictures stay in the badge's memory, so they cause no flash wear and leave your stored messages intact.
</td>
</tr>
<tr>
<td valign="top">
<img src="docs/screenshots/animation.png" alt="The frame editor with an animated skyline">
<h3>Draw and animate</h3>
Pen, shapes, fill, stamps and mirroring, plus a frame editor with onion skin. 16 motion presets turn any text or drawing into a loop, such as typewriter, rain or fire. An animation that is too large can be reduced to fit.
</td>
<td valign="top">
<img src="docs/screenshots/clipart.png" alt="The library with separate tabs for clipart and scenes">
<h3>473 built-in designs</h3>
431 icons and 42 animated scenes, with search, favorites and quick picks you can pin. Put them in a text, stamp them on a drawing, or import your own images and GIFs.
</td>
</tr>
<tr>
<td valign="top">
<img src="docs/screenshots/templates.png" alt="Templates in German, grouped by occasion">
<h3>Text and templates</h3>
Four pixel fonts with emoji and inline icons, and 26 finished messages in English and German, from name badges to birthdays.
</td>
<td valign="top">
<img src="docs/screenshots/play.png" alt="Snake in the Play dialog">
<h3>Games and party tools</h3>
Snake, Pong and Jump, dice, a coin, an oracle and a name draw. They run in the preview and, with live mode, on the badge.
</td>
</tr>
</table>

- **Long texts:** scroll documents of up to 1,000,000 characters over Bluetooth, also in the background with the phone locked. The text waits if the badge is out of range and keeps its place.
- **Scannable codes:** Micro QR, rectangular QR and Data Matrix that fit on 11 rows, checked by a decoder before you send them.
- **Safe projects:** drafts are kept automatically, each project keeps its last ten versions, and one file backs up everything.
- **Private:** no account and no cloud. The Android app has no Internet permission.

## Improved firmware

Badges with the open [FOSSASIA firmware](https://github.com/fossasia/badgemagic-firmware) gain a live mode, but its v0.2 release flickers and scrolls unevenly. Dotwave includes an improved build with a rewritten display driver, a faster live mode and immediate playback. You can choose it in the app's USB installer.

| | FOSSASIA v0.2 | Improved build in Dotwave |
| --- | --- | --- |
| **Display refresh** | 45 times per second | **360 times per second** |
| **Scrolling**, step of 50 ms | 44 to 66 ms, uneven | **50 ms, every step** |
| **Brightness while scrolling** | 27 of 50 lit columns jump by more than 30 % | **1 of 50** |
| **Changing the picture** | Can happen halfway through a pass | **Only between two passes** |
| **Live picture over Bluetooth**, Linux | About 1.4 seconds | **About 31 ms** |
| **Radio reception** | Disturbed by some pictures | **LEDs pause while the radio is active** |
| **Bluetooth upload** | Refused until the badge gets a code | **Accepted directly** |
| **After a transfer** | Returns to the menu | **Plays the new message at once** |

<sub>Display values are calculated from the firmware's timing and drive strengths, the brightness row for one sample text. The 31 ms were measured on a badge with the previous build, `dotwave4`. The time for v0.2 is calculated. While Bluetooth is connected, the radio pause lowers the refresh rate to an estimated 320.</sub>

**Status:** the current build is `v0.2-5-ge68f6f4-dotwave5`. It is based on newer FOSSASIA source with [three patches](firmware/patches) and is not an official release. The previous build, `dotwave4`, has run on a real badge. The radio pause is new in `dotwave5` and has only passed simulated tests so far. See [what was tested](docs/development.md#tested-on-a-real-badge).

For the reasons behind each fix, open the [illustrated explanation](docs/display-jitter.html) from a local copy in your browser. It shows the old and new display side by side in slow motion.

### Before you flash

> [!WARNING]
> **Flashing is optional and the wrong image can permanently disable a badge.** There is no automatic backup or rollback. Check the chip, connector, buttons and wiring first.

<img src="docs/screenshots/firmware-board.png" width="75%" alt="Choosing the board and the firmware version in Dotwave">

- **Supported hardware:** 44 × 11 badges with a CH582M chip and USB bootloader 02.40, in seven board layouts.
- **Built-in checks:** the installer reads the chip and board marker, asks for confirmation twice and verifies the firmware after writing it.
- **First install:** for the known stock badges, there is no verified way to do it without opening the case. Later updates from a working FOSSASIA firmware only need a USB cable and the KEY2 button.

Read the [firmware guide](docs/firmware.md) for the steps, evidence and recovery limits.

### What works without flashing

| | Stock firmware | FOSSASIA v0.2 | Improved build |
| --- | --- | --- | --- |
| Messages, drawings and animations over USB or Bluetooth | Yes | Yes | Yes |
| New Year countdown | As a stored set, started with the badge button | Live | Live |
| Live display, and games on the badge | No | Yes, slow on Linux | Yes |

## Get started

**Linux:** extract `dotwave-linux.tar.gz` and run `./dotwave`. You need Python 3.10+, PyQt6 with Qt WebEngine and Qt WebChannel, and BlueZ with Python GObject for Bluetooth. `./dotwave --install` adds a menu entry. See the [package names and USB access](docs/linux.md).

**Android:** install `dotwave-android.apk` on Android 8 or later with an up-to-date System WebView. For USB, use a phone with USB host support and a data cable or OTG adapter. See the [Android notes](docs/android.md).

**From source:** with Node.js 22+ and npm, run these commands. They leave out the native USB firmware installer, which has [its own build step](docs/firmware.md#build-from-source). `npm run package` builds both packages into `build/`.

```sh
npm ci
npm run build
./dotwave
```

**Send your first message**

1. Connect the badge with a USB data cable or put it in Bluetooth transfer mode.
2. Type your text and press Play to preview it.
3. Select your badge with the connection control next to **Send to badge**.
4. Choose **Send to badge**, check the messages and confirm with **Send now**.

**Sending replaces all messages stored on the badge**, and they cannot be read back. Save your project to keep a copy.

<p>
<img src="docs/screenshots/android.png" width="24%" alt="The editor on Android">
<img src="docs/screenshots/android-party.png" width="24%" alt="The New Year show on Android">
<img src="docs/screenshots/android-clipart.png" width="24%" alt="The clipart library on Android">
<img src="docs/screenshots/android-qr.png" width="24%" alt="Creating a scannable code on Android">
</p>

## Documentation

| | |
| --- | --- |
| [User guide](docs/guide.md) | New Year show, sending, drawing, saving, long texts and codes |
| [Firmware](docs/firmware.md) | Identify, install and build the firmware, and known problems |
| [Linux](docs/linux.md) · [Android](docs/android.md) | Setup, permissions, USB and Bluetooth access |
| [Building and testing](docs/development.md) | Packages, test commands and what ran on a real badge |
| [Native bridge and packets](docs/bridge.md) | How the editor talks to the apps and the badge |

## Credits

Dotwave is an independent implementation for the [FOSSASIA Badge Magic](https://badgemagic.fossasia.org/) family. Its packet and playback behavior follows the [USB uploader](https://github.com/fossasia/led-name-badge-ls32/blob/master/lednamebadge.py), [Bluetooth protocol](https://github.com/fossasia/badgemagic-firmware/blob/master/BadgeBLE.md) and [open firmware playback code](https://github.com/fossasia/badgemagic-firmware/blob/master/src/animation.c). See the [official app](https://github.com/fossasia/badgemagic-app) and [art repository](https://github.com/fossasia/badgemagic-art) for related formats.

See DENSO WAVE's [Micro QR](https://www.qrcode.com/en/codes/microqr.html) and [rMQR](https://www.qrcode.com/en/codes/rmqr.html) guides for symbol sizes. Dotwave generates codes with [bwip-js](https://github.com/metafloor/bwip-js) and reads them using [ZXing-C++](https://github.com/zxing-cpp/zxing-cpp) through WebAssembly. Bundled editor notices appear in **Guide & shortcuts → About Dotwave** and `dist/NOTICES.txt`.
