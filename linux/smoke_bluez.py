"""Optional transport integration check on a temporary, private D-Bus daemon.

The BlueZ stand-in uses dbus-python to independently exercise the production
Gio client's method signatures, notifications and orderly teardown.
"""

import threading
from unittest.mock import patch

import bluez
import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from devices import Cancellation, program
from gi.repository import Gio, GLib
from test_bluez import FakeBlueZ
from test_devices import b64, message


class ObjectManager(dbus.service.Object):
    @dbus.service.method(
        "org.freedesktop.DBus.ObjectManager", in_signature="", out_signature="a{oa{sa{sv}}}"
    )
    def GetManagedObjects(self):
        return snapshot


class Adapter(dbus.service.Object):
    @dbus.service.method(bluez.ADAPTER, in_signature="a{sv}", out_signature="")
    def SetDiscoveryFilter(self, options):
        calls.append(("filter", str(options["Transport"])))

    @dbus.service.method(bluez.ADAPTER, in_signature="", out_signature="")
    def StartDiscovery(self):
        calls.append("start")
        snapshot["/dev"][bluez.DEVICE]["RSSI"] = dbus.Int16(-44)

    @dbus.service.method(bluez.ADAPTER, in_signature="", out_signature="")
    def StopDiscovery(self):
        calls.append("stop")
        snapshot["/dev"][bluez.DEVICE].pop("RSSI", None)


class Badge(dbus.service.Object):
    @dbus.service.method(bluez.DEVICE, in_signature="", out_signature="")
    def Connect(self):
        calls.append("connect")
        snapshot["/dev"][bluez.DEVICE]["Connected"] = True

    @dbus.service.method(bluez.DEVICE, in_signature="", out_signature="")
    def Disconnect(self):
        calls.append("disconnect")
        snapshot["/dev"][bluez.DEVICE]["Connected"] = False


class Status(dbus.service.Object):
    @dbus.service.method(bluez.CHAR, in_signature="", out_signature="")
    def StartNotify(self):
        calls.append("subscribe")

    @dbus.service.method(bluez.CHAR, in_signature="", out_signature="")
    def StopNotify(self):
        calls.append("unsubscribe")

    @dbus.service.signal("org.freedesktop.DBus.Properties", signature="sa{sv}as")
    def PropertiesChanged(self, interface, changed, invalidated):
        pass


class Target(dbus.service.Object):
    @dbus.service.method(bluez.CHAR, in_signature="aya{sv}", out_signature="")
    def WriteValue(self, data, options):
        calls.append((bytes(data), str(options["type"])))
        status.PropertiesChanged(bluez.CHAR, {"Value": dbus.ByteArray(b"\0")}, [])


class Revision(dbus.service.Object):
    @dbus.service.method(bluez.CHAR, in_signature="a{sv}", out_signature="ay")
    def ReadValue(self, options):
        calls.append(("read", dict(options)))
        return dbus.ByteArray(b"(C) v0.2-0-g8e11ff4")


class Legacy(dbus.service.Object):
    @dbus.service.method(bluez.CHAR, in_signature="aya{sv}", out_signature="")
    def WriteValue(self, data, options):
        calls.append(("legacy", bytes(data), str(options["type"])))


if __name__ == "__main__":
    calls = []
    snapshot = {"/" + key.lstrip("/"): value for key, value in FakeBlueZ().objects().items()}
    snapshot["/adapter"] = {bluez.ADAPTER: {"Powered": True}}
    snapshot["/dev"][bluez.DEVICE]["Adapter"] = "/adapter"
    daemon = Gio.TestDBus.new(Gio.TestDBusFlags.NONE)
    daemon.up()
    address = daemon.get_bus_address()
    assert address
    server = dbus.bus.BusConnection(address, mainloop=DBusGMainLoop())
    name = dbus.service.BusName("org.bluez", server)
    manager = ObjectManager(name, "/")
    adapter = Adapter(name, "/adapter")
    device = Badge(name, "/dev")
    revision = Revision(name, "/2a26")
    legacy = Legacy(name, "/fee1")
    status = Status(name, "/f056")
    tx = Target(name, "/f057")
    loop = GLib.MainLoop()
    thread = threading.Thread(target=loop.run, daemon=True)
    thread.start()
    try:
        # Keep the system bus out of the test even if a real adapter is present.
        with patch.object(Gio, "dbus_address_get_for_bus_sync", return_value=address):
            found = bluez.scan_ble(Cancellation())
            assert [d["id"] for d in found] == ["ble:/dev"]
            assert calls == [("filter", "le"), "start", "stop"], calls
            calls.clear()
            result = bluez.firmware_ble(found[0]["id"], Cancellation())
            assert result == {"version": "v0.2-0-g8e11ff4"}
            assert calls == ["connect", ("read", {}), "disconnect"], calls
            calls.clear()
            payload = program(b64(message()), "ble")
            progress = []
            result = bluez.write_ble(found[0]["id"], payload, Cancellation(), progress.append, pin="0123")
            assert result == {"bytes": 80} and progress == [0, 0.2, 0.4, 0.6, 0.8, 1]
            assert calls == [
                "connect",
                ("legacy", b"0123" + bytes(12), "request"),
                *(("legacy", payload[i : i + 16], "request") for i in range(0, 80, 16)),
                "disconnect",
            ], calls
            calls.clear()
            with bluez.live(found[0]["id"], Cancellation()) as sender:
                frame = b"\x03" + bytes(range(8)) * 11
                sender(b64(frame))
        assert calls == [
            "connect",
            "subscribe",
            (b"\x02\x00", "request"),
            (frame, "request"),
            (b"\x02\x01", "request"),
            "unsubscribe",
            "disconnect",
        ], calls
    finally:
        loop.quit()
        thread.join(timeout=3)
        server.close()
        daemon.down()
    print("Private D-Bus · discovered badge, read firmware, sent PIN and program, acknowledged live frames")
