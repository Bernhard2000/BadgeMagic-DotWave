"""Read-only program inspection and explicit desktop-free USB transfers."""

import struct
from pathlib import Path

import devices

MODES = (
    "Scroll left",
    "Scroll right",
    "Scroll up",
    "Scroll down",
    "Still",
    "Animation",
    "Drop",
    "Curtain",
    "Laser",
)
LIGHT = {0: 100, 16: 75, 32: 50, 64: 25}


def describe(raw):
    """Render the first 44 stored columns of each message, directly from bytes."""
    lines = [f"Dotwave · {len(raw):,} bytes · {LIGHT[raw[5]]}% brightness"]
    offset = 64
    for i, size in enumerate(struct.unpack_from(">8H", raw, 16)):
        if not size:
            continue
        mode = raw[8 + i]
        info = [f"{i + 1}  {MODES[mode & 15]}", f"speed {1 + (mode >> 4)}", f"{size * 8} columns"]
        if raw[6] & (1 << i):
            info.append("blink")
        if raw[7] & (1 << i):
            info.append("border")
        lines.extend(["", " · ".join(info)])
        for y in range(11):
            row = ""
            for x in range(min(44, size * 8)):
                on = raw[offset + (x // 8) * 11 + y] & (128 >> (x % 8))
                row += "█" if on else "·"
            lines.append(row)
        offset += size * 11
    return "\n".join(lines)


def review(path, send=False, device=None):
    if not path.is_file():
        raise ValueError("Choose a Dotwave .bin export on disk.")
    with path.open("rb") as stream:
        raw = stream.read(devices.MAX_PROGRAM + 1)
    payload = devices.prepare_program(raw, "usb")
    print(describe(raw))
    print(f"\nFirst 44 stored columns shown · {len(payload) // 64} USB reports")
    if not send:
        return 0
    candidates = [
        (badge, node) for badge, node, _ in devices.usb_badges() if device is None or node == Path(device)
    ]
    if not candidates:
        raise ValueError("USB badge unavailable. Check the connection with ./dotwave --diagnose.")
    if len(candidates) != 1:
        raise ValueError("Multiple USB badges. Run ./dotwave --diagnose and choose one with --device.")
    badge, node = candidates[0]
    print(f"\nUSB · {node} · 0416:5020")
    if not badge["writable"]:
        raise PermissionError(devices.ACCESS_HINT)
    try:
        answer = input("Replace ALL stored messages on this badge? Type SEND to proceed. ")
    except (EOFError, KeyboardInterrupt):
        answer = ""
    if answer.strip() != "SEND":
        print("Cancelled before writing.")
        return 1

    def progress(fraction):
        print(f"\rSending {fraction:.0%}", end="", flush=True)

    try:
        result = devices.write_usb(badge["id"], payload, devices.Cancellation(), progress)
    except KeyboardInterrupt:
        print("\nInterrupted. Resend the full program before using the badge.")
        return 130
    print(f"\nLinux accepted {result['bytes']:,} bytes. Check playback on the badge.")
    return 0
