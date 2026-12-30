"""Private BlueZ sessions. No system pairing, adapter or trust changes."""

import re
import time
from contextlib import contextmanager, suppress

from devices import Cancellation, check_cancel, decode, send_packets, without_blank_packet

ADAPTER = "org.bluez.Adapter1"
DEVICE = "org.bluez.Device1"
SERVICE = "org.bluez.GattService1"
CHAR = "org.bluez.GattCharacteristic1"
NO_REVISION = "This badge does not report a readable firmware version over Bluetooth."
NO_LIVE = "Live display needs a FOSSASIA badge with the F055 streaming service."


def uuid(short):
    return f"0000{short}-0000-1000-8000-00805f9b34fb"


@contextmanager
def connection():
    try:
        from gi.repository import Gio, GLib
    except ImportError as exc:
        raise RuntimeError("Bluetooth needs Python GObject and Gio. See docs/linux.md.") from exc

    # Keep notifications on the device worker, independent of Qt's event loop.
    context = GLib.MainContext.new()
    context.push_thread_default()
    try:
        address = Gio.dbus_address_get_for_bus_sync(Gio.BusType.SYSTEM, None)
        flags = Gio.DBusConnectionFlags
        bus = Gio.DBusConnection.new_for_address_sync(
            address, flags.AUTHENTICATION_CLIENT | flags.MESSAGE_BUS_CONNECTION, None, None
        )
        try:
            yield BlueZ(bus, context)
        finally:
            bus.close_sync(None)
    except GLib.Error as exc:
        raise RuntimeError(
            f"Bluetooth: {exc.message}. Check that BlueZ and the badge are on, then scan again."
        ) from exc
    finally:
        context.pop_thread_default()


class BlueZ:
    def __init__(self, bus, context):
        self.bus = bus
        self.context = context
        self.cancel = None

    def call(self, path, interface, method, parameters=None, timeout=5):
        from gi.repository import Gio, GLib

        cancel = self.cancel
        pending = Gio.Cancellable() if isinstance(cancel, Cancellation) else None
        if pending is not None:
            cancel.interrupt = pending.cancel
        try:
            # Register first, then check in case cancellation raced with dispatch.
            if cancel is not None:
                check_cancel(cancel)
            reply = self.bus.call_sync(
                "org.bluez",
                path,
                interface,
                method,
                parameters,
                None,
                Gio.DBusCallFlags.NONE,
                timeout * 1000,
                pending,
            )
            return reply.unpack()
        except GLib.Error:
            if cancel is not None:
                check_cancel(cancel)
            raise
        finally:
            if pending is not None:
                cancel.interrupt = None

    def objects(self):
        return self.call("/", "org.freedesktop.DBus.ObjectManager", "GetManagedObjects")[0]

    def read(self, target):
        from gi.repository import GLib

        options = GLib.Variant("(a{sv})", ({},))
        return bytes(self.call(target, CHAR, "ReadValue", options, timeout=5)[0])

    def write(self, target, packet, timeout=5):
        from gi.repository import GLib

        options = {"type": GLib.Variant("s", "request")}
        self.call(target, CHAR, "WriteValue", GLib.Variant("(aya{sv})", (packet, options)), timeout)

    @contextmanager
    def notifications(self, source):
        from gi.repository import Gio

        statuses = []

        def changed(_bus, _name, _path, _iface, _signal, args, *_unused):
            fields = args.unpack()[1]
            if "Value" in fields:
                statuses.append(bytes(fields["Value"]))

        subscription = self.bus.signal_subscribe(
            "org.bluez",
            "org.freedesktop.DBus.Properties",
            "PropertiesChanged",
            source,
            CHAR,
            Gio.DBusSignalFlags.NONE,
            changed,
        )
        try:
            self.call(source, CHAR, "StartNotify")
            try:
                yield statuses
            finally:
                self.cancel = None
                with suppress(Exception):
                    self.call(source, CHAR, "StopNotify", timeout=1)
        finally:
            self.bus.signal_unsubscribe(subscription)

    def poll(self):
        while self.context.pending():
            self.context.iteration(False)


def candidates(snapshot):
    for path, interfaces in snapshot.items():
        device = interfaces.get(DEVICE)
        if not device or not device.get("Address"):
            continue
        name = device.get("Name") or "LED badge"
        normalized = re.sub("[ _-]", "", device.get("Name", "").lower())
        # FEE0 alone is also advertised by unrelated fitness trackers.
        if not normalized.startswith(("lsled", "vblab", "ledbadge", "badgemagic")) and uuid(
            "f055"
        ) not in device.get("UUIDs", ()):
            continue
        yield (
            path,
            device,
            {"id": f"ble:{path}", "name": name, "detail": device["Address"], "writable": True},
        )


def scan_ble(cancel=None):
    with connection() as client:
        from gi.repository import GLib

        client.cancel = cancel
        powered = [path for path, obj in client.objects().items() if obj.get(ADAPTER, {}).get("Powered")]
        if not powered:
            raise RuntimeError("Turn on a Bluetooth adapter in system settings, then scan again.")
        # Discovery is reference counted per client. Closing this private connection
        # also releases the session if anything interrupts the scan.
        adapter = powered[0]
        options = GLib.Variant("(a{sv})", ({"Transport": GLib.Variant("s", "le")},))
        client.call(adapter, ADAPTER, "SetDiscoveryFilter", options)
        client.call(adapter, ADAPTER, "StartDiscovery")
        try:
            if cancel is None:
                time.sleep(5)
            else:
                check_cancel(cancel, 5)
            return [
                badge
                for _, device, badge in candidates(client.objects())
                if device.get("Adapter") == adapter and ("RSSI" in device or device.get("Connected"))
            ]
        finally:
            client.cancel = None
            client.call(adapter, ADAPTER, "StopDiscovery")


def service(snapshot, path, short):
    for key, entry in snapshot.items():
        item = entry.get(SERVICE)
        if item and item.get("Device") == path and item.get("UUID", "").lower() == uuid(short):
            return key
    raise RuntimeError(NO_LIVE if short == "f055" else "This device has no FEE0 badge service.")


def characteristic(snapshot, parent, short, flag):
    for key, entry in snapshot.items():
        item = entry.get(CHAR)
        if (
            item
            and item.get("Service") == parent
            and item.get("UUID", "").lower() == uuid(short)
            and flag in item.get("Flags", ())
        ):
            return key
    raise RuntimeError(f"Missing Bluetooth characteristic {short.upper()} with {flag} support.")


def legacy_target(snapshot, path):
    return characteristic(snapshot, service(snapshot, path, "fee0"), "fee1", "write")


@contextmanager
def connected(device_id, cancel, pin):
    if pin is not None and (not isinstance(pin, str) or not re.fullmatch("[0-9]{4}", pin)):
        raise ValueError("Enter the four digits shown on the badge.")
    with connection() as client:
        client.cancel = cancel
        for path, device, badge in candidates(client.objects()):
            if badge["id"] == device_id:
                break
        else:
            raise ValueError("Bluetooth badge unavailable. Scan again.")
        check_cancel(cancel)
        own_connection = not device.get("Connected")
        try:
            if own_connection:
                client.call(path, DEVICE, "Connect", timeout=12)
            deadline = time.monotonic() + 10
            while True:
                check_cancel(cancel)
                snapshot = client.objects()
                props = snapshot.get(path, {}).get(DEVICE, {})
                if not props.get("Connected"):
                    raise RuntimeError("Badge disconnected. Scan again.")
                if props.get("ServicesResolved"):
                    break
                if time.monotonic() >= deadline:
                    raise TimeoutError("Timed out waiting for badge services. Reconnect and try again.")
                check_cancel(cancel, 0.15)
            if pin is not None:
                try:
                    service(snapshot, path, "f055")
                except RuntimeError:
                    raise RuntimeError(
                        "PIN entry requires the FOSSASIA F055 service. "
                        "Leave the PIN blank on standard badges."
                    ) from None
                target = legacy_target(snapshot, path)
                check_cancel(cancel)
                try:
                    client.write(target, pin.encode("ascii") + bytes(12))
                except InterruptedError:
                    raise
                except Exception:  # noqa: BLE001 - never echo backend diagnostics containing a PIN
                    raise RuntimeError(
                        "Badge PIN write failed. Check the displayed code and reconnect."
                    ) from None
                check_cancel(cancel, 0.12)
            yield client, snapshot, path
        finally:
            client.cancel = None
            if own_connection:
                with suppress(Exception):
                    client.call(path, DEVICE, "Disconnect", timeout=2)


def firmware_ble(device_id, cancel):
    """Read only the selected badge's Device Information firmware revision."""
    with connected(device_id, cancel, None) as (client, snapshot, path):
        try:
            target = characteristic(snapshot, service(snapshot, path, "180a"), "2a26", "read")
        except RuntimeError:
            raise RuntimeError(NO_REVISION) from None
        flags = snapshot[target][CHAR]["Flags"]
        if any(
            f in flags for f in ("encrypt-read", "encrypt-authenticated-read", "secure-read", "authorize")
        ):
            raise RuntimeError(
                "The firmware version requires protected access. Dotwave does not pair devices."
            )
        try:
            raw = client.read(target)
        except InterruptedError:
            raise
        except Exception:  # noqa: BLE001 - never include arbitrary device data in a bridge error
            raise RuntimeError(
                "Could not read the Bluetooth firmware version. Reconnect and try again."
            ) from None

        # FOSSASIA USB-C builds prefix their revision with "(C) ". Some
        # devices include C string padding. Do not pass through arbitrary text.
        match = re.fullmatch(
            rb"(?:\(C\) +)?([vV]?[0-9]{1,4}(?:\.[0-9]{1,4}){1,3}(?:[-+][a-zA-Z0-9._-]{1,24})?)",
            raw.strip(b" \x00"),
        )
        if not match or len(raw) > 48:
            raise RuntimeError(NO_REVISION)
        return {"version": match[1].decode("ascii")}


def unlock(client, snapshot, path, target):
    """Send FOSSASIA v0.2 its initial code, 0000.

    That release has no PIN setting and shows no PIN, yet refuses every upload until it has
    received the code. Later versions fixed this, so never guess a code there.
    """
    try:
        revision = characteristic(snapshot, service(snapshot, path, "180a"), "2a26", "read")
        if re.fullmatch(rb"(?:\(C\) +)?v0\.2(-0-g[0-9a-f]+)?", client.read(revision).strip(b" \x00")):
            client.write(target, b"0000" + bytes(12))
    except InterruptedError:
        raise
    except Exception:  # noqa: BLE001 - the first program packet reports a badge that is really locked
        return


def write_ble(device_id, payload, cancel, progress, pin=None):
    with connected(device_id, cancel, pin) as (client, snapshot, path):
        target = legacy_target(snapshot, path)
        try:
            service(snapshot, path, "f055")
        except RuntimeError:
            pass  # Standard firmware
        else:
            payload = without_blank_packet(payload)
            if pin is None:
                unlock(client, snapshot, path, target)

        def send(packet):
            try:
                client.write(target, packet)
            except Exception as exc:
                if "ATT error: 0x0e" not in str(exc):
                    raise
                raise RuntimeError(
                    "The badge refused the data. If it shows a four-digit PIN, enter it and try again."
                ) from exc

        return send_packets(payload, 16, send, cancel, progress, 0.12)


LIVE_START, LIVE_STOP = b"\x02\x00", b"\x02\x01"


def live_command(packet):
    """Allow only the live commands that stay in the badge's RAM.

    The same characteristic also accepts 0x06, which writes the settings to flash. A show
    sends thousands of packets, so nothing that wears the flash may pass here.
    """
    return packet if packet in (LIVE_START, LIVE_STOP) else frame(packet)


def frame(data):
    raw = data if isinstance(data, bytes) else decode(data, 89)
    if len(raw) != 89 or raw[0] != 3 or any(high > 7 for high in raw[2::2]):
        raise ValueError("Expected a live frame of 44 columns, each 11 pixels high.")
    return raw


@contextmanager
def live(device_id, cancel, pin=None):
    with connected(device_id, cancel, pin) as (client, snapshot, path):
        parent = service(snapshot, path, "f055")
        status = characteristic(snapshot, parent, "f056", "notify")
        target = characteristic(snapshot, parent, "f057", "write")
        with client.notifications(status) as statuses:

            def command(packet):
                live_command(packet)
                client.poll()
                statuses.clear()
                # BlueZ sends a frame in parts if it exceeds the MTU, which is 64 in FOSSASIA v0.2.
                # At the 200 ms interval this firmware prefers, one frame can take two seconds.
                client.write(target, packet, timeout=6)
                # F056 reports a one-byte result, separate from the ATT response. The firmware can
                # overwrite it before sending. The response confirmed delivery, so only an error counts.
                deadline = time.monotonic() + 0.4
                while not statuses:
                    client.poll()
                    if time.monotonic() >= deadline:
                        return
                    if not statuses:
                        if client.cancel is not None:
                            check_cancel(client.cancel, 0.003)
                        else:
                            time.sleep(0.003)
                if statuses[0] != b"\0":
                    raise RuntimeError("The badge rejected the live command.")

            check_cancel(cancel)
            try:
                command(LIVE_START)
                yield lambda data: command(frame(data))
            except Exception:
                # Preserve the original failure even if the badge has vanished.
                client.cancel = None
                with suppress(Exception):
                    command(LIVE_STOP)
                raise
            else:
                # The app may be closing. Still attempt to resume playback and
                # release notifications before disconnecting our connection.
                client.cancel = None
                command(LIVE_STOP)
