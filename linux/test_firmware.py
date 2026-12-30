"""Simulate the complete host boundary without opening any real USB device."""

import ctypes
import json
import os
import stat
import struct
import tempfile
import unittest
from contextlib import ExitStack, nullcontext
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

import isp_usb

import firmware

VARIANT = "usb-c-gen2-2key"
DIGEST = "6a068ed8c5a16a95521e93dfb1bfd7303273a6e4e21fbeded7080fc68a077a70"
PROBE = {"chip": "CH582", "bootloader": "02.40", "marker": "A"}
RESULT = dict(
    PROBE, marker="unknown", verified=True, rebooted=True, variant=VARIANT, version="v0.2", bytes=188760
)


def attributes(path, **values):
    path.mkdir(parents=True, exist_ok=True)
    for name, value in values.items():
        (path / name).write_text(f"{value}\n")


def fake_loader(path, address=4):
    attributes(
        path, idVendor="4348", idProduct="55e0", busnum=7, devnum=address, dev=f"189:{767 + address}"
    )
    interface = path / f"{path.name}:1.0"
    attributes(interface, bInterfaceNumber="00")
    for endpoint in ("02", "82"):
        attributes(interface / f"ep_{endpoint}", bmAttributes="02", bEndpointAddress=endpoint)
    return interface


class FakeBootloader:
    """libusb entry points and USB device nodes exist only in the temporary tree."""

    def __init__(self, base):
        self.base = base
        self.node = base / "7-1.3"
        self.interface = fake_loader(self.node)
        self.file = base / "dev/007/004"
        self.file.parent.mkdir(parents=True)
        self.file.touch()
        self.identity = (0x4348, 0x55E0)
        self.events = []
        self.ready = True
        self.mode = "ok"

    def bootloader_os(self):
        return SimpleNamespace(
            makedev=os.makedev,
            minor=os.minor,
            O_RDWR=os.O_RDWR,
            O_CLOEXEC=os.O_CLOEXEC,
            O_NOFOLLOW=os.O_NOFOLLOW,
            R_OK=os.R_OK,
            W_OK=os.W_OK,
            access=lambda path, mask: self.ready and path == self.file,
            fstat=lambda fd: SimpleNamespace(st_mode=stat.S_IFCHR, st_rdev=os.makedev(189, 771)),
            open=self.open,
            close=lambda fd: self.events.append("close"),
        )

    def open(self, path, flags):
        assert path == self.file and flags & os.O_NOFOLLOW
        self.events.append("open")
        return 42

    def libusb_init(self, context):
        context._obj.value = 11
        return 0

    def libusb_wrap_sys_device(self, context, fd, handle):
        assert context.value == 11 and fd == 42
        handle._obj.value = 12
        return 0

    def libusb_get_device(self, handle):
        assert handle.value == 12
        return 13

    def libusb_get_device_descriptor(self, device, descriptor):
        assert device == 13
        struct.pack_into("=HH", descriptor, 8, *self.identity)
        return 0

    def libusb_claim_interface(self, handle, index):
        assert index == 0
        self.events.append("claim")
        return 0

    def libusb_bulk_transfer(self, handle, endpoint, data, size, moved, timeout):
        self.events.append(endpoint)
        assert timeout == 500
        if endpoint == 2:
            assert bytes(data[:size]) == b"test"
            moved._obj.value = size - int(self.mode == "short")
        else:
            assert endpoint == 0x82 and size == 64
            if self.mode == "timeout":
                return -7
            if self.mode == "disconnect":
                return -4
            ctypes.memmove(data, b"abc", 3)
            moved._obj.value = 3
        return 0

    def libusb_release_interface(self, handle, index):
        self.events.append("release")
        return 0

    def libusb_close(self, handle):
        self.events.append("unwrap")

    def libusb_exit(self, context):
        self.events.append("exit")

    def run(self, action, variant, digest, exchange, progress, output, capacity):
        assert (variant, digest) == ((VARIANT.encode(), DIGEST.encode()) if action else (b"", b""))
        assert capacity >= 4096
        progress(b"Checking chip", 0.125)
        data = (ctypes.c_ubyte * 4)(*b"test")
        reply = (ctypes.c_ubyte * 128)()
        length = exchange(data, 4, reply, 128, 500)
        if length == -1:
            result = (
                dict(RESULT, rebooted=False) if self.mode == "disconnect" else {"error": "I/O failure."}
            )
        else:
            assert length == 3 and bytes(reply[:length]) == b"abc"
            result = RESULT if action else PROBE
        encoded = json.dumps(result).encode()
        output[: len(encoded)] = encoded
        return len(encoded)


class FirmwareTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.root = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        self.fake = FakeBootloader(self.root)
        for obj, name, value in (
            (isp_usb, "SYSFS", self.root),
            (isp_usb, "USBFS", self.root / "dev"),
            (isp_usb, "os", self.fake.bootloader_os()),
            (isp_usb, "libusb", lambda: self.fake),
            (firmware, "engine", lambda: self.fake.run),
            (firmware, "inhibit_sleep", lambda: nullcontext(True)),
        ):
            stack.enter_context(patch.object(obj, name, value))
        self.approve = Mock(return_value=True)
        self.host = firmware.Firmware(self.approve)
        self.stage = Mock()
        self.device = self.host.status()["loaders"][0]["id"]
        self.probe = {"op": "firmwareProbe", "deviceId": self.device}
        self.flash = dict(self.probe, op="firmwareFlash", variant=VARIANT, sha256=DIGEST, confirm="FLASH")

    def test_host_variants_match_release_and_fixture_digest(self):
        catalog = json.loads((Path(__file__).resolve().parents[1] / "firmware/catalog.json").read_text())
        self.assertEqual(
            [release["version"] for release in catalog["releases"]], ["v0.2-5-ge68f6f4-dotwave2", "v0.2"]
        )
        for release in catalog["releases"]:
            images = {image["variant"]: image for image in release["images"]}
            self.assertEqual(len(images), 7)
            for variant, image in images.items():
                self.assertEqual(firmware.bundled(variant, image["sha256"]), release["version"])
                for wrong in ((variant + "-slotA", image["sha256"]), (variant, "0" * 64), (None, None)):
                    with self.assertRaisesRegex(ValueError, "bundled"):
                        firmware.bundled(*wrong)
        self.assertEqual(images[VARIANT]["sha256"], DIGEST)  # v0.2 comes last
        self.assertEqual(images[VARIANT]["bytes"], RESULT["bytes"])

    def test_inventory_without_installer_or_serial_leakage(self):
        for port, maker, product, serial in (
            ("7-2", "wch.cn", "CH583", ""),
            ("7-3", "FOSSASIA WAS HERE", "LED Badge Magic", "BM1144-C fw: v0.2-0-g8 PRIVATE"),
            ("7-4", "Other", "Badge", "PRIVATE"),
        ):
            attributes(
                self.root / port,
                idVendor="0416",
                idProduct="5020",
                manufacturer=maker,
                product=product,
                serial=serial,
                bcdDevice="0100",
            )
        with patch.object(firmware, "engine", side_effect=RuntimeError("Unavailable")):
            status = self.host.status()
        self.assertFalse(status["available"])
        self.assertEqual(status["reason"], "Unavailable")
        self.assertEqual([x["family"] for x in status["badges"]], ["stock", "open", "unknown"])
        self.assertNotIn("version", status["badges"][0])
        self.assertEqual(status["badges"][1]["version"], "v0.2-0-g8")
        self.assertNotIn("PRIVATE", json.dumps(status))
        self.assertEqual(self.fake.events, [])

    def test_locked_access_command_uses_only_validated_attachment(self):
        self.fake.ready = False
        loader = self.host.status()["loaders"][0]
        self.assertFalse(loader["writable"])
        command = loader["accessCommand"]
        for token in (
            "sudo -v",
            "grep -Fxq 4348",
            "grep -Fxq 55e0",
            "devnum",
            "busnum",
            "stat -Lc",
            "setfacl",
            str(self.fake.file),
        ):
            self.assertIn(token, command)
        with self.assertRaises(PermissionError):
            self.host.handle(self.flash, self.stage)
        self.approve.assert_not_called()
        self.assertFalse(self.fake.events)

    def test_reject_ambiguous_stale_and_non_bulk_interfaces(self):
        second = fake_loader(self.root / "7-2", 5)
        with self.assertRaisesRegex(RuntimeError, "other WCH"):
            self.host.handle(self.flash, self.stage)
        attributes(second / "ep_82", bmAttributes="03")
        self.assertFalse(self.host.status()["available"])
        with self.assertRaisesRegex(RuntimeError, "one badge"):
            self.host.handle(self.probe, self.stage)
        attributes(second.parent, idVendor="ffff")
        attributes(self.fake.interface / "ep_02", bmAttributes="03")
        self.assertEqual(self.host.status()["loaders"], [])
        attributes(self.fake.interface / "ep_02", bmAttributes="02")
        self.host.status()
        self.fake.node.rename(self.root / "unplugged")
        fake_loader(self.fake.node)
        with self.assertRaisesRegex(RuntimeError, "changed"):
            self.host.handle(self.flash, self.stage)
        self.approve.assert_not_called()
        self.assertFalse(self.fake.events)

    def test_normal_badge_beside_an_unrelated_bootloader_blocks_probe_and_install(self):
        # Also recheck if a second device appears after the last scan.
        attributes(self.root / "7-2", idVendor="0416", idProduct="5020")
        for request in (self.probe, self.flash):
            with self.assertRaisesRegex(RuntimeError, "separate bootloader"):
                self.host.handle(request, self.stage)
        status = self.host.status()
        self.assertFalse(status["available"])
        self.assertIn("separate bootloader", status["reason"])
        self.assertEqual(self.host.targets, {})
        self.approve.assert_not_called()
        self.assertFalse(self.fake.events)

    def test_confirmation_and_variant_guards(self):
        for override in (
            {"confirm": "yes"},
            {"variant": "url"},
            {"variant": []},
            {"sha256": DIGEST.upper()},
        ):
            with self.assertRaises(ValueError):
                self.host.handle(dict(self.flash, **override), self.stage)
        self.approve.assert_not_called()
        self.approve.return_value = False
        with self.assertRaisesRegex(RuntimeError, "cancelled"):
            self.host.handle(self.flash, self.stage)
        self.approve.assert_called_once_with(self.host.targets[self.device], f"v0.2 for {VARIANT}", True)
        self.assertFalse(self.fake.events)

    def test_attachment_rechecked_after_confirmation_and_on_open(self):
        def replace(*args):
            attributes(self.fake.node, devnum=5, dev="189:772")
            return True

        self.approve.side_effect = replace
        with self.assertRaisesRegex(RuntimeError, "changed"):
            self.host.handle(self.flash, self.stage)
        self.assertFalse(self.fake.events)
        fake_loader(self.fake.node)
        self.host.status()
        self.fake.identity = (0x0416, 0x5020)
        with self.assertRaisesRegex(RuntimeError, "changed"):
            self.host.handle(self.probe, self.stage)
        self.assertEqual(self.fake.events, ["open", "unwrap", "exit", "close"])

    def test_probe_then_install_progress_and_cleanup(self):
        self.assertEqual(self.host.handle(self.probe, self.stage), PROBE)
        self.approve.assert_not_called()
        self.stage.assert_called_once_with("Checking chip", 0.125)
        self.assertEqual(self.host.handle(self.flash, self.stage), RESULT)
        self.assertEqual(
            self.fake.events, 2 * ["open", "claim", 2, 130, "release", "unwrap", "exit", "close"]
        )
        with self.assertRaisesRegex(RuntimeError, "scan again"):
            self.host.handle(self.flash, self.stage)
        self.approve.assert_called_once()

    def test_propagate_transport_errors_and_release_handles(self):
        for mode, reason in (("short", "Incomplete"), ("timeout", "timed out")):
            self.fake.mode = mode
            self.fake.events.clear()
            self.host.status()
            with self.assertRaisesRegex(RuntimeError, f"I/O failure.*{reason}.*re-enter ISP"):
                self.host.handle(self.flash, self.stage)
            self.assertEqual(self.fake.events[-4:], ["release", "unwrap", "exit", "close"])
            self.assertEqual(self.fake.events.count(130), int(mode != "short"))

    def test_only_adapter_can_authorize_verified_reset_disconnect(self):
        self.fake.mode = "disconnect"
        self.assertEqual(self.host.handle(self.flash, self.stage), dict(RESULT, rebooted=False))
        for override in (
            {"chip": "CH583"},
            {"verified": False},
            {"variant": "other"},
            {"version": "v0.2-5-ge68f6f4-dotwave2"},
        ):
            with self.assertRaises(RuntimeError):
                firmware.validate_result(dict(RESULT, **override), VARIANT, "v0.2")


class PrepareTests(unittest.TestCase):
    def test_offers_the_bootloader_rule_only_while_it_is_missing(self):
        with tempfile.TemporaryDirectory() as root:
            folder = Path(root)
            with patch.object(firmware.isp_usb, "RULES", (folder, folder / "absent")):
                self.assertFalse(firmware.isp_usb.rule_installed())
                (folder / "70-dotwave.rules").write_text('ATTRS{idVendor}=="0416"\n# 4348 55e0\n')
                self.assertFalse(firmware.isp_usb.rule_installed())
                (folder / "71-dotwave-bootloader.rules").write_text(firmware.isp_usb.RULE + "\n")
                self.assertTrue(firmware.isp_usb.rule_installed())
        self.assertIn(firmware.isp_usb.RULE, firmware.isp_usb.PREPARE)
        self.assertNotIn("chmod", firmware.isp_usb.PREPARE)

    def test_only_a_plain_board_number_crosses_the_bridge(self):
        self.assertEqual(
            firmware.validate_result(dict(PROBE, marker="B", board=1, uid="x"), "", "")["board"], 1
        )
        for board in (True, "1", -1, 256, None):
            self.assertNotIn("board", firmware.validate_result(dict(PROBE, board=board), "", ""))


@unittest.skipUnless(firmware.ADAPTER.is_file(), "Optional Linux adapter has not been built")
class NativeTests(unittest.TestCase):
    def test_probe_and_install_recheck_the_attached_board_before_writing(self):
        configuration = bytearray(26)
        configuration[:2] = bytes([0x1F, 0])
        configuration[14:18] = bytes([0, 2, 4, 0])
        replies = {
            0xA1: bytes([0x82, 0x16]),
            0xA7: bytes(configuration),
            0xAB: bytes([4, 0, 0x57, 0x41, 0x4E, 0]),
        }
        seen = []
        reads = []
        board = 1

        def exchange(request, length, reply, capacity, timeout):
            assert length > 0 and timeout > 0
            op = request[0]
            seen.append(op)
            assert op in replies, f"Unexpected operation during board check {op:#x}"
            payload = replies[op]
            if op == 0xAB:
                reads.append(bytes(request[3:length]))
                if len(reads) == 2:
                    payload = bytes([4, 0, board, 0, 0, 0xAA])
            packet = bytes([op, 0, len(payload), 0]) + payload
            assert len(packet) <= capacity
            ctypes.memmove(reply, packet, len(packet))
            return len(packet)

        result = firmware.invoke(firmware.engine(), "", "", "", exchange, Mock())
        self.assertEqual(result, {"chip": "CH582", "bootloader": "02.40", "marker": "B", "board": 1})
        self.assertEqual(set(seen), set(replies))
        # Two reads of four bytes each: the marker and the board number.
        self.assertEqual(reads, [bytes([0, 0, 0, 0, 4, 0]), bytes([0, 3, 0, 0, 4, 0])])

        # A previous good probe must not allow a different display to be flashed.
        board = 2
        seen.clear()
        reads.clear()
        with self.assertRaisesRegex(RuntimeError, "0x02"):
            firmware.invoke(firmware.engine(), VARIANT, DIGEST, "v0.2", exchange, Mock())
        self.assertEqual(set(seen), set(replies))
        self.assertEqual(reads, [bytes([0, 0, 0, 0, 4, 0]), bytes([0, 3, 0, 0, 4, 0])])

    def test_adapter_checks_image_digest_before_io(self):
        exchange = Mock(side_effect=AssertionError("Must not access USB"))
        with self.assertRaises(RuntimeError):
            firmware.invoke(firmware.engine(), VARIANT, "0" * 64, "v0.2", exchange, Mock())
        exchange.assert_not_called()

    def test_adapter_reports_probe_transport_failure(self):
        exchange = Mock(side_effect=OSError("Simulated USB failure"))
        with self.assertRaisesRegex(RuntimeError, "Simulated USB failure"):
            firmware.invoke(firmware.engine(), "", "", "", exchange, Mock())
        self.assertTrue(exchange.called)


if __name__ == "__main__":
    unittest.main()
