import queue
import threading
import unittest
from contextlib import contextmanager
from unittest.mock import patch

from test_devices import b64, message
from worker import DeviceWorker


class DeviceWorkerTests(unittest.TestCase):
    def setUp(self):
        self.events = queue.Queue()
        self.ended = threading.Event()
        self.worker = DeviceWorker(self.events.put, self.ended.set)
        self.worker.start()

    def tearDown(self):
        self.worker.stop()
        self.worker.join(timeout=2)
        self.assertFalse(self.worker.is_alive())

    def next(self):
        return self.events.get(timeout=2)

    def test_select_and_cancel(self):
        request = {"id": "test", "op": "write", "kind": "usb", "deviceId": "id", "data": b64(message())}
        with patch("devices.write_usb") as write:
            self.worker.submit(request)
            self.assertIn("Scan", self.next()["error"])
            write.assert_not_called()
        with patch("devices.scan_usb", return_value=[{"id": "id"}]):
            self.worker.submit({"id": "scan", "op": "scan", "kind": "usb"})
            self.assertEqual(self.next()["result"], [{"id": "id"}])

        def waiting(device, payload, cancel, progress):
            progress(0)
            if cancel.wait(2):
                raise InterruptedError("cancelled")

        with patch("devices.write_usb", side_effect=waiting):
            self.worker.submit(request)
            self.assertEqual(self.next(), {"id": "test", "progress": 0})
            with self.assertRaises(RuntimeError):
                self.worker.submit(request)
            self.assertFalse(self.worker.cancel("different"))
            self.assertTrue(self.worker.cancel("test"))
            self.assertEqual(self.next(), {"id": "test", "error": "cancelled"})
            self.assertFalse(self.worker.cancel("test"))

    def test_firmware_only_on_scanned_ble_badge_without_pin(self):
        request = {"id": "revision", "op": "firmwareBle", "deviceId": "ble:/badge"}
        with patch("bluez.firmware_ble", return_value={"version": "v0.2"}) as read:
            self.worker.submit(request)
            self.assertIn("Scan", self.next()["error"])
            with patch("bluez.scan_ble", return_value=[{"id": "ble:/badge"}]):
                self.worker.submit({"id": "scan", "op": "scan", "kind": "ble"})
                self.assertEqual(self.next()["result"], [{"id": "ble:/badge"}])
            self.worker.submit(dict(request, pin="0000"))
            self.assertIn("PIN", self.next()["error"])
            read.assert_not_called()
            self.worker.submit(request)
            self.assertEqual(self.next(), {"id": "revision", "result": {"version": "v0.2"}})
            read.assert_called_once_with("ble:/badge", self.worker.cancelled)

    def test_stop_during_frame(self):
        sent, ack = threading.Event(), threading.Event()

        @contextmanager
        def session(*args):
            def frame(data):
                sent.set()
                ack.wait(2)

            yield frame

        with patch("bluez.scan_ble", return_value=[{"id": "target"}]), patch("bluez.live", session):
            self.worker.submit({"id": "scan", "op": "scan", "kind": "ble"})
            self.assertEqual(self.next()["result"], [{"id": "target"}])
            self.worker.submit({"id": "start", "op": "liveStart", "deviceId": "target"})
            self.assertTrue(self.next()["result"])
            self.worker.submit({"id": "frame", "op": "liveFrame"})
            self.assertTrue(sent.wait(2))
            self.worker.submit({"id": "stop", "op": "liveStop"})
            self.assertFalse(self.ended.is_set())
            ack.set()
            self.assertEqual(self.next(), {"id": "frame", "result": True})
            self.assertEqual(self.next(), {"id": "stop", "result": True})
            self.assertTrue(self.ended.is_set())
            self.worker.submit({"id": "late", "op": "liveFrame"})
            self.assertIn("ended", self.next()["error"])

    def test_idle_ends_live_without_another_request(self):
        closed = threading.Event()

        @contextmanager
        def session(*args):
            try:
                yield lambda data: None
            finally:
                closed.set()

        with patch("worker.IDLE_SECONDS", 0.1), patch("bluez.live", session):
            self.worker.scanned["ble"].add("target")
            self.worker.submit({"id": "start", "op": "liveStart", "deviceId": "target"})
            self.assertTrue(self.next()["result"])
            deadline = self.worker.idle_deadline
            self.worker.submit({"id": "overlap", "op": "scan", "kind": "usb"})
            self.assertIn("Stop", self.next()["error"])
            self.assertEqual(deadline, self.worker.idle_deadline)
            self.assertTrue(self.ended.wait(1))
            self.assertTrue(closed.is_set())
            self.worker.submit({"id": "late", "op": "liveFrame"})
            self.assertIn("ended", self.next()["error"])
