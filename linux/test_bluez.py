from contextlib import contextmanager, nullcontext
import threading
import unittest
from unittest.mock import patch

import bluez as b
from devices import Cancellation
from test_devices import b64


class FakeBlueZ:
    def __init__(self):
        self.data = {
            "/dev": {b.DEVICE: {"Name": "LSLED", "Address": "01", "ServicesResolved": True}},
            "/legacy": {b.SERVICE: {"Device": "/dev", "UUID": b.uuid("fee0")}},
            "/live": {b.SERVICE: {"Device": "/dev", "UUID": b.uuid("f055")}},
        }
        for short, parent, flag in [("fee1", "/legacy", "write"), ("f056", "/live", "notify"),
                                    ("f057", "/live", "write")]:
            self.data[short] = {b.CHAR: {"Service": parent, "UUID": b.uuid(short), "Flags": [flag]}}
        self.calls = []
        self.writes = []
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

    def test_legacy(self):
        progress = []
        data = bytes(range(32))
        result = b.write_ble("ble:/dev", data, self.cancel, progress.append, pin="0123")
        self.assertEqual(result, {"bytes": 32})
        self.assertEqual(self.fake.writes, [("fee1", b"0123" + bytes(12)), ("fee1", data[:16]),
                                            ("fee1", data[16:])])
        self.assertEqual(self.fake.calls, ["Connect", "Disconnect"])
        self.assertEqual(progress, [0, 0.5, 1])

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
        self.assertEqual(self.fake.writes, [("f057", b"\x02\0"), ("f057", frame),
                                            ("f057", b"\x02\x01")])
        self.assertEqual(self.fake.calls, ["Connect", "subscribe:f056", "unsubscribe", "Disconnect"])

    def test_no_live_fallback(self):
        self.fake.data["f057"][b.CHAR]["MTU"] = 91
        with self.assertRaisesRegex(RuntimeError, "MTU"), b.live("ble:/dev", self.cancel):
            self.fail()
        del self.fake.data["/live"]
        with self.assertRaisesRegex(RuntimeError, "F055"), b.live("ble:/dev", self.cancel):
            self.fail()
        self.assertEqual(self.fake.writes, [])

    def test_no_config_commands(self):
        for bad in [bytes(89), b"\x06" + bytes(88), b"\x03" + bytes(87),
                    b"\x03" + bytes(87) + b"\x08"]:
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

    def test_live_ack_timeout_resumes_and_disconnects(self):
        write = self.fake.write

        def drop_frame_ack(target, packet, timeout):
            write(target, packet, timeout)
            if packet[0] == 3:
                self.fake.statuses.clear()

        self.fake.write = drop_frame_ack
        with self.assertRaises(TimeoutError), b.live("ble:/dev", self.cancel) as send:
            with patch.object(b.time, "monotonic", side_effect=[0, 3]):
                send(b64(b"\x03" + bytes(88)))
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
