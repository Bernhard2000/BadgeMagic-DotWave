import threading
import unittest
from contextlib import contextmanager, nullcontext
from unittest.mock import patch

import bluez as b
from devices import Cancellation, program
from test_devices import b64, message


class LiveCommandTests(unittest.TestCase):
    def test_live_commands_never_reach_flash(self):
        frame = b"\x03" + bytes(88)
        for allowed in (b"\x02\x00", b"\x02\x01", frame):
            self.assertEqual(b.live_command(allowed), allowed)
        # 0x05 and 0x06 prepare and save badge settings.
        for command in set(range(256)) - {3}:
            for packet in (bytes([command]), bytes([command]) + bytes(88)):
                with self.assertRaises(ValueError):
                    b.live_command(packet)


class FakeBlueZ:
    def __init__(self):
        self.data = {
            "/dev": {b.DEVICE: {"Name": "LSLED", "Address": "01", "ServicesResolved": True}},
            "/legacy": {b.SERVICE: {"Device": "/dev", "UUID": b.uuid("fee0")}},
            "/info": {b.SERVICE: {"Device": "/dev", "UUID": b.uuid("180a")}},
            "/live": {b.SERVICE: {"Device": "/dev", "UUID": b.uuid("f055")}},
        }
        for short, parent, flag in [
            ("2a26", "/info", "read"),
            ("fee1", "/legacy", "write"),
            ("f056", "/live", "notify"),
            ("f057", "/live", "write"),
        ]:
            self.data[short] = {b.CHAR: {"Service": parent, "UUID": b.uuid(short), "Flags": [flag]}}
        self.calls = []
        self.writes = []
        self.revision = b"(C) v0.2-0-g8e11ff4"
        self.statuses = []
        self.next_status = b"\0"

    def objects(self):
        return self.data

    def call(self, path, interface, method, **kwargs):
        self.calls.append(method)
        self.data[path][interface]["Connected"] = method == "Connect"

    @contextmanager
    def notifications(self, source):
        self.calls.append(f"subscribe:{source}")
        try:
            yield self.statuses
        finally:
            self.calls.append("unsubscribe")

    def poll(self):
        pass

    def read(self, target):
        self.calls.append(f"read:{target}")
        return self.revision

    def write(self, target, packet, timeout=5):
        self.writes.append((target, packet))
        if target == "f057":
            self.statuses.append(self.next_status)
            self.next_status = b"\0"


class BlueZTests(unittest.TestCase):
    def setUp(self):
        self.fake = FakeBlueZ()
        self.cancel = threading.Event()
        patcher = patch.object(b, "connection", return_value=nullcontext(self.fake))
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_scan_filter(self):
        device = self.fake.data["/dev"][b.DEVICE]
        for name in ("LSLED", "VBLAB", "LED Badge Magic", "LED_Badge-Magic"):
            device["Name"] = name
            self.assertEqual(next(b.candidates(self.fake.data))[2]["name"], name)
        device.update(Name="Band", UUIDs=[b.uuid("fee0")])
        self.assertEqual(list(b.candidates(self.fake.data)), [])

    def test_shutdown_stops_active_discovery(self):
        try:
            import gi  # noqa: F401
        except ImportError:
            self.skipTest("Gio is optional without Bluetooth")
        self.fake.data["/adapter"] = {b.ADAPTER: {"Powered": True}}

        def discovery(path, interface, method, *args):
            self.fake.calls.append(method)
            if method == "StartDiscovery":
                self.cancel.set()
            if method == "StopDiscovery":
                self.assertIsNone(self.fake.cancel)

        self.fake.call = discovery
        with self.assertRaises(InterruptedError):
            b.scan_ble(self.cancel)
        self.assertEqual(self.fake.calls, ["SetDiscoveryFilter", "StartDiscovery", "StopDiscovery"])

    def test_firmware_reads_only_standard_version_and_preserves_existing_connection(self):
        self.assertEqual(b.firmware_ble("ble:/dev", self.cancel), {"version": "v0.2-0-g8e11ff4"})
        self.assertEqual(self.fake.calls, ["Connect", "read:2a26", "Disconnect"])
        self.fake.revision = b"(C) v0.2-5-ge68f6f4-dotwave3"
        self.assertEqual(b.firmware_ble("ble:/dev", self.cancel), {"version": "v0.2-5-ge68f6f4-dotwave3"})
        self.fake.calls.clear()
        self.fake.data["/dev"][b.DEVICE]["Connected"] = True
        self.fake.revision = b"1.2.3\0"
        self.assertEqual(b.firmware_ble("ble:/dev", self.cancel), {"version": "1.2.3"})
        self.assertEqual(self.fake.calls, ["read:2a26"])
        self.assertEqual(self.fake.writes, [])

    def test_firmware_rejects_non_version_or_sensitive_values(self):
        for value in (
            b"",
            b"N/A",
            b"AA:BB:CC:DD:EE:FF",
            b"v1.2\nUID",
            b"v1.2\0PRIVATE",
            b"v1.2\xff",
            b"v1.2" + bytes(60),
        ):
            self.fake.revision = value
            with self.assertRaisesRegex(RuntimeError, "does not report"):
                b.firmware_ble("ble:/dev", self.cancel)
            self.assertEqual(self.fake.calls[-1], "Disconnect")
        self.assertEqual(self.fake.writes, [])

    def test_firmware_skips_protected_unrelated_and_missing_services(self):
        item = self.fake.data["2a26"][b.CHAR]
        item["Flags"].append("encrypt-read")
        with self.assertRaisesRegex(RuntimeError, "protected"):
            b.firmware_ble("ble:/dev", self.cancel)
        item["Flags"] = ["read"]
        item["UUID"] = b.uuid("2a25")  # Serial Number String must never be read.
        with self.assertRaisesRegex(RuntimeError, "does not report"):
            b.firmware_ble("ble:/dev", self.cancel)
        item["UUID"] = b.uuid("2a26")
        self.fake.data["/info"][b.SERVICE]["Device"] = "/another"
        with self.assertRaisesRegex(RuntimeError, "does not report"):
            b.firmware_ble("ble:/dev", self.cancel)
        self.assertEqual(self.fake.calls, ["Connect", "Disconnect"] * 3)
        self.assertEqual(self.fake.writes, [])

    def test_firmware_read_failure_still_releases_owned_connection(self):
        with (
            patch.object(self.fake, "read", side_effect=TimeoutError("PRIVATE")),
            self.assertRaisesRegex(RuntimeError, "Could not read") as caught,
        ):
            b.firmware_ble("ble:/dev", self.cancel)
        self.assertNotIn("PRIVATE", str(caught.exception))
        self.assertEqual(self.fake.calls, ["Connect", "Disconnect"])
        self.assertEqual(self.fake.writes, [])

    def test_firmware_service_timeout_releases_connection_without_reading(self):
        self.fake.data["/dev"][b.DEVICE]["ServicesResolved"] = False
        with patch.object(b.time, "monotonic", side_effect=[0, 11]), self.assertRaises(TimeoutError):
            b.firmware_ble("ble:/dev", self.cancel)
        self.assertEqual(self.fake.calls, ["Connect", "Disconnect"])
        self.assertEqual(self.fake.writes, [])

    def test_legacy(self):
        progress = []
        data = program(b64(message()), "ble")
        result = b.write_ble("ble:/dev", data, self.cancel, progress.append, pin="0123")
        self.assertEqual(result, {"bytes": 80})
        packets = [("fee1", data[i : i + 16]) for i in range(0, 80, 16)]
        self.assertEqual(self.fake.writes, [("fee1", b"0123" + bytes(12)), *packets])
        self.assertEqual(self.fake.calls, ["Connect", "Disconnect"])
        self.assertEqual(progress, [0, 0.2, 0.4, 0.6, 0.8, 1])

    def test_only_v02_receives_its_initial_code(self):
        data = program(b64(message()), "ble")
        code = ("fee1", b"0000" + bytes(12))
        for revision, needed in (
            (b"(C) v0.2-0-g8e11ff4", True),
            (b"v0.2", True),
            (b"v0.2-1-gd85683b", False),
            (b"(C) v0.2-5-ge68f6f4-dotwave3", False),
            (b"v0.1", False),
            (b"v0.3\0", False),
        ):
            self.fake.writes.clear()
            self.fake.revision = revision
            b.write_ble("ble:/dev", data, self.cancel, lambda _: None)
            self.assertEqual(code in self.fake.writes, needed, revision)
            self.assertEqual(len(self.fake.writes), 5 + needed)
        # Standard firmware has no F055 service. It gets no code and no version request.
        del self.fake.data["/live"]
        self.fake.revision = b"v0.2"
        self.fake.calls.clear()
        self.fake.writes.clear()
        b.write_ble("ble:/dev", data, self.cancel, lambda _: None)
        self.assertEqual(self.fake.calls, ["Connect", "Disconnect"])
        self.assertNotIn(code, self.fake.writes)

    def test_open_firmware_gets_no_packet_after_the_last_column(self):
        raw = message(16)
        data = program(b64(raw), "ble")
        self.assertEqual(len(data), len(raw) + 16)
        for expected in (len(raw), len(raw) + 16):
            self.fake.writes.clear()
            b.write_ble("ble:/dev", data, self.cancel, lambda _: None, None)
            packets = [packet for _, packet in self.fake.writes if packet[:4] != b"0000"]
            self.assertEqual(b"".join(packets), data[:expected])
            self.fake.data.pop("/live", None)  # Standard firmware next

    def test_refused_upload_mentions_the_pin(self):
        self.fake.revision = b"v0.3"
        with (
            patch.object(self.fake, "write", side_effect=OSError("Operation failed with ATT error: 0x0e")),
            self.assertRaisesRegex(RuntimeError, "four-digit PIN"),
        ):
            b.write_ble("ble:/dev", program(b64(message()), "ble"), self.cancel, lambda _: None)

    def test_pin(self):
        for invalid in ("", "123", "12345", "０１２３", 1234):
            with self.assertRaises(ValueError):
                b.write_ble("ble:/dev", bytes(16), self.cancel, None, pin=invalid)
        del self.fake.data["/live"]
        with self.assertRaisesRegex(RuntimeError, "F055"):
            b.write_ble("ble:/dev", bytes(16), self.cancel, None, pin="1234")
        self.assertEqual(self.fake.writes, [])

    def test_characteristic_on_another_device(self):
        self.fake.data["/legacy"][b.SERVICE]["Device"] = "/another"
        with self.assertRaisesRegex(RuntimeError, "FEE0"):
            b.write_ble("ble:/dev", bytes(16), self.cancel, None)
        self.assertEqual(self.fake.writes, [])

    def test_live(self):
        frame = b"\x03" + b"\x01\x07" * 44
        with b.live("ble:/dev", self.cancel) as send:
            send(b64(frame))
        self.assertEqual(self.fake.writes, [("f057", b"\x02\0"), ("f057", frame), ("f057", b"\x02\x01")])
        self.assertEqual(self.fake.calls, ["Connect", "subscribe:f056", "unsubscribe", "Disconnect"])

    def test_live_works_with_the_small_mtu_of_v02(self):
        self.fake.data["f057"][b.CHAR]["MTU"] = 64
        with b.live("ble:/dev", self.cancel) as send:
            send(b64(b"\x03" + bytes(88)))
        self.assertEqual(len(self.fake.writes), 3)

    def test_no_live_fallback(self):
        del self.fake.data["/live"]
        with self.assertRaisesRegex(RuntimeError, "F055"), b.live("ble:/dev", self.cancel):
            self.fail()
        self.assertEqual(self.fake.writes, [])

    def test_no_config_commands(self):
        for bad in [bytes(89), b"\x06" + bytes(88), b"\x03" + bytes(87), b"\x03" + bytes(87) + b"\x08"]:
            with self.assertRaises(ValueError):
                b.frame(b64(bad))

    def test_ack_error(self):
        with self.assertRaisesRegex(RuntimeError, "rejected"), b.live("ble:/dev", self.cancel) as send:
            self.fake.next_status = b"\xff"
            send(b64(b"\x03" + bytes(88)))
        self.assertEqual(self.fake.writes[-1], ("f057", b"\x02\x01"))
        self.assertEqual(self.fake.calls[-2:], ["unsubscribe", "Disconnect"])

    def test_live_cleanup_on_shutdown_and_existing_connection(self):
        self.fake.data["/dev"][b.DEVICE]["Connected"] = True
        with b.live("ble:/dev", self.cancel):
            self.cancel.set()
        self.assertEqual(self.fake.writes[-1], ("f057", b"\x02\x01"))
        self.assertEqual(self.fake.calls, ["subscribe:f056", "unsubscribe"])
        self.assertIsNone(self.fake.cancel)

    def test_lost_status_does_not_end_the_session_but_a_failed_write_does(self):
        write = self.fake.write

        def flaky(target, packet, timeout):
            write(target, packet, timeout)
            if packet[0] == 3:
                self.fake.statuses.clear()
                if packet[1]:
                    raise TimeoutError("no response")

        self.fake.write = flaky
        with self.assertRaises(TimeoutError), b.live("ble:/dev", self.cancel) as send:
            send(b64(b"\x03" + bytes(88)))
            send(b64(b"\x03\x01" + bytes(87)))
        self.assertEqual(self.fake.writes[-1], ("f057", b"\x02\x01"))
        self.assertEqual(self.fake.calls[-2:], ["unsubscribe", "Disconnect"])

    def test_blocking_call_cancellation(self):
        try:
            from gi.repository import GLib
        except ImportError:
            self.skipTest("Gio is optional without Bluetooth")
        token = Cancellation()

        class FakeBus:
            def call_sync(self, *args):
                token.set()
                if not args[-1].is_cancelled():
                    raise AssertionError("Gio did not receive cancellation")
                raise GLib.Error("Operation cancelled")

        client = b.BlueZ(FakeBus(), None)
        client.cancel = token
        with self.assertRaises(InterruptedError):
            client.call("/dev", b.DEVICE, "Connect")
        self.assertIsNone(token.interrupt)
