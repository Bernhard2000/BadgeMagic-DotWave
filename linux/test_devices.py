import base64
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

import devices


def b64(data):
    return base64.b64encode(data).decode("ascii")


def message(count=1):
    raw = bytearray(64 + count * 11)
    raw[:6] = b"wang\0\x40"
    raw[30:32] = count.to_bytes(2, "big")
    return raw


class ProgramTests(unittest.TestCase):
    def test_padding_and_capacity(self):
        for kind, size in (("usb", 128), ("ble", 80)):
            payload = devices.program(b64(message()), kind)
            self.assertEqual(payload, message().ljust(size, b"\0"))
            self.assertEqual(len(devices.program(b64(message(738)), kind)), 8192)
            with self.assertRaises(ValueError):
                devices.program(b64(message(739)), kind)
        self.assertEqual(len(devices.program(b64(message(16)), "ble")), 256)
        self.assertEqual(len(devices.program(b64(message(64)), "usb")), 768)

    def test_malformed(self):
        for bad in [message(0), b"", message()[:-1], message() + b"\0", b"bogus" * 15]:
            with self.assertRaises(ValueError):
                devices.program(b64(bad), "usb")
        for index, value in [(4, 1), (5, 65), (8, 0x80), (15, 9), (16, 1)]:
            data = message()
            data[index] = value
            with self.assertRaises(ValueError):
                devices.program(b64(data), "ble")
        for bad in ("#$", "é", "QQ=", 3):
            with self.assertRaises(ValueError):
                devices.decode(bad, 16)

    def test_cancel_stops_packets(self):
        cancel = threading.Event()
        sent = []
        progress = []

        def send(packet):
            sent.append(packet)
            cancel.set()

        with self.assertRaises(InterruptedError):
            devices.send_packets(bytes(128), 64, send, cancel, progress.append, 0)
        self.assertEqual(sent, [bytes(64)])
        self.assertEqual(progress, [0])

    def test_final_report_cannot_claim_success_after_timeout_or_cancel(self):
        cancel = threading.Event()
        progress = []
        with (
            patch.object(devices.time, "monotonic", side_effect=[0, 1, 31]),
            self.assertRaises(TimeoutError),
        ):
            devices.send_packets(bytes(64), 64, lambda data: None, cancel, progress.append, 0)
        with self.assertRaises(InterruptedError):
            devices.send_packets(bytes(64), 64, lambda data: cancel.set(), cancel, progress.append, 0)
        self.assertEqual(progress, [0, 0])


class HidTests(unittest.TestCase):
    # Observed CH583 report descriptor.
    descriptor = bytes.fromhex("0600ff0901a101090215002600ff750895408106090215002600ff750895409106c0")

    def test_descriptor(self):
        self.assertTrue(devices.is_badge_hid(self.descriptor))
        for bad in [
            b"",
            b"\x85\x01" + self.descriptor,
            self.descriptor[:-3],
            b"\xa4" + self.descriptor,
            self.descriptor.replace(b"\x91\x06", b"\x91\x07"),
            self.descriptor.replace(b"\x95\x40", b"\x95\x20"),
        ]:
            self.assertFalse(devices.is_badge_hid(bad))

    def test_select_and_send(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            entry = root / "hidraw4"
            entry.mkdir()
            hid = root / "usb" / "0003:0416:5020.0004"
            hid.mkdir(parents=True)
            (entry / "device").symlink_to(hid)
            (entry / "dev").write_text("1:3")
            (hid.parent / "bInterfaceClass").write_text("03")
            (hid / "report_descriptor").write_bytes(self.descriptor)
            (hid / "uevent").write_text("HID_ID=0003:00000416:00005021")
            self.assertEqual(list(devices.usb_badges(root)), [])
            (hid / "uevent").write_text(f"HID_ID={devices.HID_ID}\nHID_NAME=Test")
            badges = list(devices.usb_badges(root, root / "missing"))
            badge = badges[0][0]
            self.assertFalse(badge["writable"])
            badge["writable"] = True
            token = badge["id"]
            cancel = threading.Event()
            progress = []
            with (
                patch.object(devices, "usb_badges", return_value=[(badge, Path("/dev/null"), entry)]),
                patch.object(devices.os, "write", return_value=65) as write,
            ):
                with self.assertRaises(ValueError):
                    devices.write_usb("/dev/null", bytes(64), cancel, progress.append)
                write.assert_not_called()
                result = devices.write_usb(token, bytes(range(128)), cancel, progress.append)
                self.assertEqual(result, {"bytes": 128})
                self.assertEqual(
                    [x.args[1] for x in write.call_args_list],
                    [b"\0" + bytes(range(64)), b"\0" + bytes(range(64, 128))],
                )
                self.assertEqual(progress, [0, 0.5, 1])
                write.return_value = 64
                with self.assertRaises(OSError):
                    devices.write_usb(token, bytes(64), cancel, progress.append)
                (entry / "dev").write_text("1:5")
                with self.assertRaisesRegex(OSError, "changed"):
                    devices.write_usb(token, bytes(64), cancel, progress.append)
                self.assertEqual(write.call_count, 3)
