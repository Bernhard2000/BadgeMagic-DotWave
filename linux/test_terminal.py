import io
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

import devices
import terminal


def export():
    raw = bytearray(64 + 3 * 11)
    raw[:6] = b"wang\0\x10"
    raw[6:10] = bytes([1, 2, 0x54, 0x65])
    raw[16:20] = bytes([0, 1, 0, 2])
    raw[64] = 128
    raw[75] = 1
    raw[86] = 128
    return raw


class TerminalTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.file = Path(temp.name) / "export.bin"
        self.file.write_bytes(export())
        self.phone = ({"id": "usb:test", "writable": True}, Path("/dev/hidraw4"), None)
        self.other = ({"id": "usb:other", "writable": True}, Path("/dev/hidraw5"), None)
        self.output = io.StringIO()
        redirect = redirect_stdout(self.output)
        redirect.__enter__()
        self.addCleanup(redirect.__exit__, None, None, None)
        self.scan = self.mock(devices, "usb_badges", return_value=[self.phone])
        self.write = self.mock(devices, "write_usb", return_value={"bytes": 128})
        self.confirm = self.mock("builtins", "input", return_value="SEND")

    def mock(self, obj, name, **kwargs):
        change = (
            patch(f"{obj}.{name}", **kwargs) if isinstance(obj, str) else patch.object(obj, name, **kwargs)
        )
        self.addCleanup(change.stop)
        return change.start()

    def test_preview_reads_separate_blocks_without_any_hardware_access(self):
        self.assertEqual(terminal.review(self.file), 0)
        self.scan.assert_not_called()
        self.write.assert_not_called()
        self.confirm.assert_not_called()
        preview = self.output.getvalue()
        self.assertIn("75% brightness", preview)
        self.assertIn("Still · speed 6 · 8 columns · blink\n█·······", preview)
        self.assertIn("Animation · speed 7 · 16 columns · border\n·······██·······", preview)

    def test_invalid_export_fails_before_discovery(self):
        for invalid in [b"", export() + b"\0", bytes(8193), b"wang" * 100]:
            self.file.write_bytes(invalid)
            with self.assertRaises(ValueError):
                terminal.review(self.file, True)
        self.scan.assert_not_called()
        self.write.assert_not_called()

    def test_requires_matching_writable_target_and_explicit_confirmation(self):
        for candidates, path, error in [
            ([], None, ValueError),
            ([self.phone, self.other], None, ValueError),
            ([self.phone], "/dev/null", ValueError),
            ([({"id": "usb:test", "writable": False}, self.phone[1], None)], None, PermissionError),
        ]:
            self.scan.return_value = candidates
            with self.assertRaises(error):
                terminal.review(self.file, True, path)
        self.confirm.assert_not_called()
        self.scan.return_value = [self.phone]
        for answer in ["", "yes", EOFError, KeyboardInterrupt]:
            self.confirm.side_effect = [answer]
            self.assertEqual(terminal.review(self.file, True), 1)
        self.write.assert_not_called()

    def test_sends_same_previewed_bytes_to_selected_interface(self):
        self.scan.return_value = [self.phone, self.other]
        self.assertEqual(terminal.review(self.file, True, "/dev/hidraw5"), 0)
        self.confirm.assert_called_once()
        self.write.assert_called_once()
        self.assertEqual(self.write.call_args.args[0:2], ("usb:other", export().ljust(128, b"\0")))
