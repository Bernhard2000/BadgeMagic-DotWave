# Dotwave host contract v1

The Linux and Android shells load only the packaged, offline editor in `dist/index.html` at the repository root. Build it with `npm ci && npm run build` first. The assets use relative paths. Provide persistent DOM storage, a native file chooser for standard single-file HTML inputs, and a private bridge. No remote content or arbitrary URLs in the privileged page. No web server is required.

* Android exposes `window.Dotwave.postMessage(jsonString)` via a restricted WebView bridge. Linux registers a QWebChannel object called `Dotwave` with that slot. When `window.qt?.webChannelTransport` exists the editor will load `qrc:///qtwebchannel/qwebchannel.js`, construct the channel and use `channel.objects.Dotwave`.
* Requests are JSON strings containing `{id, op, ...}` where id is a unique short string. For each, the host executes `window.dotwaveReceive({...})` with a **plain JSON object** (safely JSON encoded), either `{id, result}` or `{id, error: "user-readable message"}`. During a write, emit `{id, progress: number}` in [0,1] before final settlement. Result can be any JSON value. Reply to failed requests too. The UI will never deliberately run overlapping transfers.
* `op: "info"` returns `{platform:"linux"|"android", version:string}`.
* `op: "scan", kind: "usb"|"ble"` returns an array of `{id:string, name:string, detail:string, writable:boolean}`. ID is opaque and stable for this attachment, shown via detail (USB path or BLE address). Only discover compatible 0416:5020 USB HID interfaces and likely BLE badges. BLE requests runtime permissions if needed and scans for ~5 s. For ordinary messaging request USB permission only on a write. Android permission prompt counts as writable. Linux missing permissions should still show the device with writable false and a useful detail. Scan anew before opening the selected USB device, verify IDs and interface, never trust paths from JS.
* `op:"write", kind:"usb"|"ble", deviceId:string, data:string` contains base64 of the entire unpadded 'wang' program (64 byte header + 11 * sum(lengths) bytes). Validate header, declared lengths and 8 KiB limit again natively. Pad USB with zeros to multiple of 64, send 64-byte HID reports (Linux hidraw prefix report ID 0, Android USB interrupt OUT endpoint without prefix). For BLE pad with zeros to the next 16-byte boundary as in FOSSASIA, never exceed 8192. Write sequentially with responses to FEE0/FEE1, allow pacing (~120 ms), timeouts and cancellation. Return `{bytes:number}` (padded bytes) on success. Never flash firmware or auto-write on connect. Never simulate hardware success.
* `op:"cancel", requestId:string` cancels a current write (original write rejects if interrupted). Returns true if cancellation requested, false if no longer active.
* `op:"save", name:string, mime:string, data:string` invokes a native save dialog for the given suggested filename and base64 content, returns true on successful save or false on user cancellation. Never write silently. Cap exports at 16 MiB decoded.
* `op:"awake", enabled:boolean` keeps screen awake while streaming (Android FLAG_KEEP_SCREEN_ON, Linux best effort or false). Return boolean for support.
* On Android back the shell can call `window.dotwaveBack?.() === true` to dismiss an in-app dialog before exiting. Keep editor state across rotation. Use edge-to-edge insets so the content is unobstructed.

The web-only build works as a standalone offline editor and offers download exports. Only the native apps perform hardware I/O.

## Optional FOSSASIA BLE live display

The editor explicitly requests live mode. Never fall back to a persistent write. All operations return true on success and a user-readable error on failure. Only use these commands on a verified F055 service. Send acknowledged writes to F057 and keep one frame in flight. Do not subscribe to the F056 status. It only fails outside live mode, FOSSASIA v0.2 can lose it, and it costs one more radio event for every frame.

* `op:"liveStart", deviceId:string` establishes a BLE session for the selected badge. Check the service and characteristic and send bytes 02 00. Ask for an MTU of at least 92, but do not require it. Longer frames go out as GATT long writes. The write response confirms each command.
* `op:"liveFrame", data:string` decodes to exactly 89 bytes. Require command 03 and 44 little-endian 11-bit words (bit 0 at top). The client awaits each result before sending the next frame.
* `op:"liveStop"` leaves the live display with bytes 02 01 and disconnects. Also clean up on shutdown, unexpected disconnect or a stalled client. Live mode has no firmware commands.

### Scheduled shows

Live displays that must continue without the editor (New Year show, clock, countdown, scores, playlist, long text) use a native player. The editor renders frames ahead of time. The host sends whichever frame is due by its own wall clock, skips frames that are already over, and reconnects by itself.

* `op:"showStart", deviceId:string, pin?:string, title:string, tag:string` connects like `liveStart` and returns true once the badge has entered live mode. Android then runs a foreground service with a notification. Linux keeps the show in the system tray when its window is closed. Other device operations are refused until the show ends.
* `op:"showQueue", from:number, to:number, frames:string, times:number[], order:number[], replace:boolean, last:boolean` appends a chunk. `from` and `to` are epoch milliseconds. `frames` is base64 of n × 88 bytes, 44 little-endian columns each. `times` are strictly increasing offsets from `from`, and `order` names the frame for each time. `replace` drops everything queued from `from` on. `last` ends the show at `to`. Limits per chunk: 20,000 frames, 80,000 times and 12 hours.
* `op:"showStatus"` returns `{state, title, tag, until, at, paused, error}` with state `idle`, `connecting`, `playing`, `reconnecting` or `ended`. A reloaded editor uses it to find a running show.
* `op:"showPause", paused:boolean` holds or continues a paced show. Other shows ignore it.
* `op:"showStop"` leaves live mode and disconnects.
* `op:"battery", ask:boolean` (Android) returns whether the app is exempt from battery optimization. With `ask` it opens the system question.

**Long texts are paced.** `showStart` with `paced:true` gives the show its own clock. `from`, `to` and `until` are then milliseconds since the first column of the text, not since the epoch. The host shows every queued picture in order, makes up for one late step at most, and lets this clock stand still during a pause and while the badge is out of reach. It ends the show after 30 minutes without the badge. `at` in the status is the time of the picture on the badge. The host stores the last status of a paced show, so an editor that was closed can restore the bookmark.

**Scrolling text is one strip.** With `scroll:true` in `showQueue`, `frames` holds single columns of two bytes instead of whole pictures, at least 44 of them. Each entry in `order` is then the first column of a 44-column picture. Five minutes of text take about 24 KB instead of 1 MB.

### Flash wear

Live display must never write the badge's flash. In FOSSASIA firmware v0.2, command 03 copies the frame into the display buffer in RAM and command 02 only switches live mode on or off. Bonding is disabled, so reconnecting stores nothing either. The same characteristic also accepts 06, which writes the settings to flash. Both hosts therefore allow only `02 00`, `02 01` and complete `03` frames, checked where the packet is sent (`live_command` in `linux/bluez.py`, `liveCommand` in `BadgeProgram.java`). Do not add a live effect that uses `write`: each stored upload erases and rewrites data flash once.

For open firmware that requests pairing, a user-supplied optional string field `pin` on a BLE `write` or `liveStart` must be four decimal digits. Check that the open profile is present before sending the digits as ASCII padded to 16 bytes on FEE1. Keep the PIN in memory only for this dialog and never log it.

FOSSASIA v0.2 refuses every BLE upload with ATT error 0E until it has received a code, although it has no PIN setting and shows no PIN. The code is always its initial value, 0000. Without a user-supplied PIN, both hosts read the firmware revision before a `write` and send 0000 only to that release. The next commit, [d85683b](https://github.com/fossasia/badgemagic-firmware/commit/d85683b8cace2f5ca5d05d417d776ba0342dcc38), fixed this. Never send a guessed code to any other version. On all F055 badges, leave out the blank packet after an aligned program. The firmware has already saved and answers it with the same error.

## Firmware

See the [firmware host contract](firmware-bridge.md) for descriptor checks, Bluetooth revision reads, read-only USB bootloader identification, installation safeguards and the native callback ABI. These are separate operations. A normal write sends a badge program only.
