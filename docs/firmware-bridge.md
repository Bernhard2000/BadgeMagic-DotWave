# Firmware host contract

Firmware operations are separate from regular badge messaging. The renderer never receives USB primitives, file paths to open, firmware bytes, or commands to execute. The only installable files are the complete FOSSASIA images in `firmware/catalog.json`, seven for each of two versions, compiled into the native adapter. Open firmware advertises a version in the USB serial. The connected stock-looking CH583 reported no serial number.

## Bridge messages

Use the existing envelope and progress handling. The new requests are

- `{id,op:"firmwareStatus"}` only enumerates USB descriptors, without permission prompts or writes. Return `{available:boolean,reason?:string,badges:[{name:string,detail:string,family:"stock"|"open"|"unknown",version?:string,canRequestAccess?:boolean}],loaders:[{id:string,name:string,detail:string,writable:boolean,accessCommand?:string}],prepareCommand?:string}`. Linux sends `prepareCommand` while no udev rule covers the bootloader. It is a fixed text, and the app never runs it. The renderer may repeat this request every half second to wait for the bootloader. When an Android host sets canRequestAccess, a separate explicit firmwareStatus request with requestAccess:true can ask for normal USB access to inspect the firmware version. The available flag requires the native adapter and is also cleared on a mixed or malformed USB inventory. A stock match is a hint, based on the normal USB identity wch.cn / CH583. A FOSSASIA or LED Badge Magic identifier is a hint for open firmware. Only expose the version portion after `fw:` if readable. No chip UID. Loaders are WCH ISP `4348:55e0` with expected USB bulk endpoints 0x02 OUT and 0x82 IN. A phone that can ask for USB permission counts as writable. The optional Linux accessCommand must be based on verified numeric descriptors and check the current vendor/product before granting temporary access.
- `{id,op:"firmwareBle",deviceId:string}` reads the standard Bluetooth Device Information firmware revision characteristic (180A/2A26) on a previously scanned badge and returns `{version:string}`. It accepts no PIN or program data and never starts a live session. Dotwave makes no pairing request. A missing, restricted or unreadable version produces a diagnostic.
- `{id,op:"firmwareProbe",deviceId:string}` identifies the selected bootloader and reads the chip, bootloader revision and a four-byte OEM settings marker. If the marker belongs to build B, it also reads the four bytes at `0x300`, where that build stores its board number. No erasing, programming, configuration change or reboot. Return `{chip:"CH582",bootloader:string,marker:"A"|"B"|"unknown",board?:number}`. `board` is present only when the stored bytes have the form `<id> 00 00 aa`. The marker is only a hint when original settings survive. The request targets an ID from the last status scan, with a fresh check for exactly one matching device on opening it.
- `{id,op:"firmwareFlash",deviceId:string,variant:string,sha256:string,confirm:"FLASH"}` sends the exact selected variant ID and lowercase hex SHA-256 from the bundled manifest. The digest also selects the version, and the result must name that version. Require literal confirm, an unambiguous scanned target and no other device operation. The renderer requires selecting a board variant, checking two hardware/risk acknowledgments and typing FLASH before a deliberate Install button click. No auto-start on connection or probe. Ask for explicit native confirmation for an install, with no default acceptance, before invoking the engine. A short timeout in ISP mode makes it important to let the user prepare everything before connecting. Return `{chip:"CH582",bootloader:string,marker:"A"|"B"|"unknown",board?:number,verified:true,rebooted:boolean,version:string,variant:string,bytes:number}`. Relay progress as `{id,progress:0.0,stage:"Checking chip"}`, using the actual fraction and human-readable stage from the engine. No cancellation once flashing starts. Keep device I/O off the UI thread, block ordinary closure where possible during firmware installation, prevent sleep, close/release all handles. Never automatically retry. If installation fails, report the actual error and tell the user to re-enter ISP mode for recovery if the configuration or flash may have changed.

## Engine ABI

The guide is optional and its result is never authorization to flash. Both hosts refuse to open a bootloader if a normal badge is also attached. These are separate USB devices and the app cannot tell which one the user meant. Check the inventory again after permission or confirmation dialogs.

Action 1 repeats the read-only settings check on the current handle while the adapter still blocks writes. A failed read aborts. For the build B marker, only the complete board record `01 00 00 aa` permits installation. Action 0 still reports the observed number, or omits it if the record is invalid. The other markers have no reliable board number. Hardware confirmation is required in all cases. These checks do not infer button wiring or authorize an image automatically.

The Rust adapter uses ch32-rs/wchisp. Both hosts own their USB transport. Exchange sends exactly the requested bytes to 0x02, requires a full transfer, then reads up to 64 bytes on 0x82 using the given timeout in milliseconds. Responses can be shorter than 64 bytes. Exchange must return the actual response length or raise/report an I/O failure. There are no concurrent callbacks. For an intentional final MCU reset, a missing response can be expected, and the engine reports this separately. The adapter checks its compiled-in image, a CH582 chip ID, the bootloader revision 02.40 and a consistent chip identity before sending any destructive command. Stage callbacks contain a human-readable string and a fraction in [0,1].

Android loads `libdotwave_isp.so` via `System.loadLibrary("dotwave_isp")`. The class `app.dotwave.BadgeIsp` has the following instance methods (not static). Do not obfuscate the class or method names.

```java
native String runNative(int action, String variant, String sha256);
byte[] exchange(byte[] request, int timeoutMs) throws IOException;
void progress(String stage, double fraction);
```

Linux loads `build/native/linux/libdotwave_isp.so` relative to the application root (including in a packaged installation). The signatures follow the native C ABI. Pointers to raw bytes use uint8_t, terminated strings use char. No user data pointer is needed because Python can provide closure-backed callbacks. The result buffer should be at least 4096 bytes.

```c
typedef int32_t (*exchange_fn)(const uint8_t *request, uint32_t length, uint8_t *reply, uint32_t capacity, uint32_t timeout_ms);
typedef void (*progress_fn)(const char *stage, double fraction);
int32_t dotwave_isp_run(int32_t action, const char *variant, const char *sha256, exchange_fn exchange, progress_fn progress, uint8_t *result, uint32_t capacity);
```

Return -1 from the Linux exchange callback on transport errors and retain the original error for diagnosis. Linux run returns the number of JSON bytes, or -1 on ABI/buffer failure. Both run methods return UTF-8 JSON with the above result directly, or `{"error":"Message"}`. Turn an error into a bridge error, not a successful result. Action 0 is probe (pass empty strings), action 1 is flash (pass variant and digest). Other actions are invalid. No USB interface can be selected from a callback or command provided by web content.

Variants are `micro-usb-gen1-2key`, `micro-usb-gen1-4key`, `usb-c-gen2-2key`, `usb-c-gen2-2key-key2-top`, `usb-c-gen2-4key`, `usb-c-gen3-2key` and `usb-c-gen3-4key`. Both bundled versions use the same IDs, so an image is identified by variant and digest together. The IDs are the middle portions of [the official release filenames](https://github.com/fossasia/badgemagic-firmware/releases/tag/release-0.2). No standalone slot images.
