"""One device worker owns all native handles, including the live BLE session."""

import queue
import threading
import time
from contextlib import ExitStack, suppress

import bluez
import devices

from firmware import Firmware

IDLE_SECONDS = 15


class DeviceWorker(threading.Thread):
    def __init__(self, respond, live_ended=None, approve_install=None):
        super().__init__(daemon=True, name="Badge I/O")
        self.respond = respond
        self.firmware = Firmware(approve_install)
        self.live_ended = live_ended
        self.jobs = queue.Queue(maxsize=1)
        self.lock = threading.Lock()
        self.pending = None
        self.stop_request = None
        self.cancelled = devices.Cancellation()
        self.closing = threading.Event()
        self.scanned = {"usb": set(), "ble": set()}
        self.session = ExitStack()
        self.send_frame = None
        self.idle_deadline = 0

    def submit(self, request):
        with self.lock:
            if (
                request["op"] == "liveStop"
                and self.pending
                and not self.stop_request
                and self.pending[1] in ("liveStart", "liveFrame")
            ):
                # Let the in-flight acknowledgement arrive before sending stop.
                self.stop_request = request
                return
            if self.pending is not None or self.closing.is_set():
                raise RuntimeError("The badge is busy. Wait for the current operation to finish.")
            self.pending = (request["id"], request["op"])
            self.cancelled.clear()
            self.jobs.put_nowait(request)

    @property
    def installing(self):
        with self.lock:
            return self.pending is not None and self.pending[1] == "firmwareFlash"

    def cancel(self, request_id):
        with self.lock:
            if self.pending != (request_id, "write"):
                return False
            self.cancelled.set()
            return True

    def stop(self):
        with self.lock:
            self.closing.set()
            self.cancelled.set()
            with suppress(queue.Full):
                self.jobs.put_nowait(None)

    def end_live(self):
        if self.send_frame is None:
            return
        self.send_frame = None
        try:
            self.session.close()
        finally:
            if self.live_ended and not self.closing.is_set():
                self.live_ended()

    def run(self):
        try:
            while not self.closing.is_set():
                try:
                    timeout = max(0, self.idle_deadline - time.monotonic()) if self.send_frame else None
                    request = self.jobs.get(timeout=timeout)
                except queue.Empty:
                    with suppress(Exception):
                        self.end_live()
                    continue
                if request is None or self.closing.is_set():
                    break
                if self.send_frame and time.monotonic() >= self.idle_deadline:
                    with suppress(Exception):
                        self.end_live()
                request_id = request["id"]
                try:
                    reply = {"result": self.handle(request)}
                except Exception as exc:  # noqa: BLE001 - reply to the caller and keep the I/O thread alive
                    if request["op"] == "liveFrame":
                        with suppress(Exception):
                            self.end_live()
                    reply = {"error": str(exc) or "The badge operation failed."}
                finally:
                    del request
                    with self.lock:
                        self.pending = None
                        if self.stop_request and not self.closing.is_set():
                            self.pending = (self.stop_request["id"], "liveStop")
                            self.jobs.put_nowait(self.stop_request)
                            self.stop_request = None
                if not self.closing.is_set():
                    self.respond({"id": request_id, **reply})
        finally:
            with suppress(Exception):
                self.end_live()

    def handle(self, request):
        op = request["op"]
        if op == "liveStop":
            self.end_live()
            return True
        if op == "liveFrame":
            if self.send_frame is None:
                raise RuntimeError("Live display has ended. Start a new session.")
            self.send_frame(request.get("data"))
            self.idle_deadline = time.monotonic() + IDLE_SECONDS
            return True
        if self.send_frame is not None:
            raise RuntimeError("Stop the live display first.")

        if op in ("firmwareStatus", "firmwareProbe", "firmwareFlash"):

            def stage(label, fraction):
                if not self.closing.is_set():
                    self.respond({"id": request["id"], "stage": label, "progress": fraction})

            return self.firmware.handle(request, stage)

        kind = "ble" if op in ("liveStart", "firmwareBle") else request.get("kind")
        if kind not in self.scanned:
            raise ValueError("Choose USB or Bluetooth.")
        if op == "scan":
            self.scanned[kind].clear()
            badges = devices.scan_usb() if kind == "usb" else bluez.scan_ble(self.cancelled)
            self.scanned[kind].update(badge["id"] for badge in badges)
            return badges

        device_id = request.get("deviceId")
        if device_id not in self.scanned[kind]:
            raise ValueError("Scan for the badge and select it first.")
        pin = request.get("pin")
        if op == "firmwareBle":
            if pin is not None:
                raise ValueError("A Bluetooth firmware check never sends a PIN.")
            return bluez.firmware_ble(device_id, self.cancelled)
        if op == "liveStart":
            self.send_frame = self.session.enter_context(bluez.live(device_id, self.cancelled, pin))
            self.idle_deadline = time.monotonic() + IDLE_SECONDS
            return True
        if op != "write":
            raise ValueError("Unknown device operation.")
        payload = devices.program(request.get("data"), kind)

        def progress(fraction):
            if not self.closing.is_set():
                self.respond({"id": request["id"], "progress": fraction})

        if kind == "usb":
            if pin is not None:
                raise ValueError("Badge PINs only apply to Bluetooth.")
            return devices.write_usb(device_id, payload, self.cancelled, progress)
        return bluez.write_ble(device_id, payload, self.cancelled, progress, pin)
