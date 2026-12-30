"""Dotwave badge program validation and Linux USB HID transport."""

import base64
import binascii
import os
import stat
import struct
import threading
import time
from pathlib import Path

MAX_PROGRAM = 8192
HID_ID = "0003:00000416:00005020"
ACCESS_HINT = "Grant access with linux/70-dotwave.rules, then reconnect. See docs/linux.md."


class Cancellation(threading.Event):
    """Wake packet pacing and interrupt a blocking Gio operation, if attached."""

    interrupt = None

    def set(self):
        super().set()
        interrupt = self.interrupt
        if interrupt is not None:
            interrupt()


def decode(data, limit):
    if not isinstance(data, str) or len(data) > 4 * ((limit + 2) // 3):
        raise ValueError(f"Expected base64 data up to {limit:,} bytes.")
    try:
        raw = base64.b64decode(data, validate=True)
    except (ValueError, binascii.Error) as exc:
        raise ValueError("Invalid base64 data.") from exc
    if len(raw) > limit:
        raise ValueError(f"Data exceeds {limit:,} bytes.")
    return raw


def program(data, kind):
    return prepare_program(decode(data, MAX_PROGRAM), kind)


def prepare_program(raw, kind):
    """Validate an unpadded editor export, then apply transport-specific padding."""
    if len(raw) > MAX_PROGRAM:
        raise ValueError(f"Data exceeds {MAX_PROGRAM:,} bytes.")
    if len(raw) < 64 or not raw.startswith(b"wang\0") or raw[5] not in (0, 16, 32, 64):
        raise ValueError("Invalid badge header or brightness.")
    sizes = struct.unpack_from(">8H", raw, 16)
    if not sum(sizes) or len(raw) != 64 + 11 * sum(sizes):
        raise ValueError("The badge program does not match the eight message lengths.")
    if any(value >> 4 > 7 or value & 15 > 8 for value in raw[8:16]):
        raise ValueError("Unknown badge speed or display mode.")
    if kind == "usb":
        padding = -len(raw) % 64
    elif kind == "ble":
        # Badge Magic finishes an aligned BLE payload with a blank packet too.
        padding = min(16 - len(raw) % 16, MAX_PROGRAM - len(raw))
    else:
        raise ValueError("Choose USB or Bluetooth.")
    return raw + bytes(padding)


def without_blank_packet(payload):
    """FOSSASIA firmware saves with the last column and refuses the extra BLE packet."""
    used = 64 + 11 * sum(struct.unpack_from(">8H", payload, 16))
    return payload[: -(-used // 16) * 16]


def check_cancel(cancel, delay=0):
    if cancel.wait(delay):
        raise InterruptedError(
            "Transfer cancelled. Send the full program again to finish updating the badge."
        )


def send_packets(payload, size, send, cancel, progress, pause):
    progress(0)
    deadline = time.monotonic() + (480 if size == 16 else 30)

    def check_deadline():
        if time.monotonic() >= deadline:
            raise TimeoutError("Transfer timed out. Reconnect the badge and try again.")

    for start in range(0, len(payload), size):
        check_cancel(cancel, pause if start else 0)
        check_deadline()
        send(payload[start : start + size])
        # A report can finish after cancellation or cross the deadline, including
        # the very last report. Do not publish 100% in those cases.
        check_cancel(cancel)
        check_deadline()
        progress((start + size) / len(payload))
    return {"bytes": len(payload)}


def is_badge_hid(descriptor):
    """Check that the HID interface takes unnumbered 64-byte output reports."""
    bits = size = count = i = 0
    while i < len(descriptor):
        tag = descriptor[i]
        length = (0, 1, 2, 4)[tag & 3]
        i += 1
        if tag == 0xFE or i + length > len(descriptor):
            return False
        value = int.from_bytes(descriptor[i : i + length], "little")
        i += length
        item = tag & 0xFC
        if item in (0x84, 0xA4, 0xB4):  # Report ID or unsupported global push/pop
            return False
        if item == 0x74:
            size = value
        elif item == 0x94:
            count = value
        elif item == 0x90:  # Output
            if not length or value & 1 or not size or not count:
                return False  # A constant padding field isn't a badge payload.
            bits += size * count
    return bits == 512


def usb_badges(sysfs=Path("/sys/class/hidraw"), dev=Path("/dev")):
    for entry in sorted(sysfs.glob("hidraw[0-9]*")):
        try:
            hid = (entry / "device").resolve(strict=True)
            fields = dict(
                line.split("=", 1) for line in (hid / "uevent").read_text().splitlines() if "=" in line
            )
            if fields.get("HID_ID") != HID_ID:
                continue
            if (hid.parent / "bInterfaceClass").read_text().strip() != "03":
                continue
            if not is_badge_hid((hid / "report_descriptor").read_bytes()):
                continue
            path = dev / entry.name
            writable = os.access(path, os.W_OK)
            detail = f"{path} · 0416:5020"
            if not writable:
                detail += f" · {ACCESS_HINT}"
            # The HID instance suffix changes on unplug, even if hidrawN is reused.
            yield (
                {
                    "id": f"usb:{hid.name}",
                    "name": fields.get("HID_NAME") or "LED badge",
                    "detail": detail,
                    "writable": writable,
                },
                path,
                entry,
            )
        except (OSError, UnicodeError):
            continue  # Disconnected while enumerating.


def scan_usb():
    return [badge for badge, _, _ in usb_badges()]


def write_usb(device_id, payload, cancel, progress):
    check_cancel(cancel)
    for badge, path, entry in usb_badges():
        if badge["id"] == device_id:
            break
    else:
        raise ValueError("Badge disconnected or replaced. Scan again.")
    if not badge["writable"]:
        raise PermissionError(ACCESS_HINT)
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CLOEXEC | os.O_NOFOLLOW)
    except PermissionError as exc:
        raise PermissionError(ACCESS_HINT) from exc
    try:
        # Match the open character device to sysfs again before the first report.
        info = os.fstat(fd)
        major, minor = map(int, (entry / "dev").read_text().split(":"))
        instance = (entry / "device").resolve(strict=True).name
        if (
            not stat.S_ISCHR(info.st_mode)
            or info.st_rdev != os.makedev(major, minor)
            or f"usb:{instance}" != device_id
        ):
            raise OSError("USB device changed. Scan again.")

        def send(packet):
            # Linux hidraw expects report ID zero even for an unnumbered report.
            if os.write(fd, b"\0" + packet) != 65:
                raise OSError("Incomplete USB report. Reconnect the badge and try again.")

        return send_packets(payload, 64, send, cancel, progress, 0.01)
    finally:
        os.close(fd)
