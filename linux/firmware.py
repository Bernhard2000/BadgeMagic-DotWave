"""Private host contract for the optional bundled FOSSASIA USB installer."""

import ctypes as c
import json
from contextlib import contextmanager, nullcontext
from pathlib import Path

import isp_usb

ADAPTER = Path(__file__).resolve().parents[1] / "build/native/linux/libdotwave_isp.so"
CATALOG = Path(__file__).resolve().parents[1] / "firmware/catalog.json"
BYTE_PTR = c.POINTER(c.c_uint8)
EXCHANGE = c.CFUNCTYPE(c.c_int32, BYTE_PTR, c.c_uint32, BYTE_PTR, c.c_uint32, c.c_uint32)
PROGRESS = c.CFUNCTYPE(None, c.c_char_p, c.c_double)


def bundled(variant, digest):
    """Return the version of a bundled image. Only the exact pair of board and digest counts."""
    for release in json.loads(CATALOG.read_text())["releases"]:
        for image in release["images"]:
            if image["variant"] == variant and image["sha256"] == digest:
                return release["version"]
    raise ValueError("Choose a supported bundled firmware image.")


def engine():
    try:
        run = c.CDLL(str(ADAPTER)).dotwave_isp_run
    except (OSError, AttributeError) as exc:
        raise RuntimeError(
            "This Linux build has no compatible firmware installer. Badge editing still works."
        ) from exc
    run.argtypes = [c.c_int32, c.c_char_p, c.c_char_p, EXCHANGE, PROGRESS, BYTE_PTR, c.c_uint32]
    run.restype = c.c_int32
    return run


@contextmanager
def inhibit_sleep(what="sleep:idle", why="Installing badge firmware"):
    # logind releases its inhibitor when the last copy of the Unix FD closes.
    # Hold the reply's FD list for the entire operation, including device teardown.
    inhibitor = None
    try:
        from gi.repository import Gio, GLib
    except (ImportError, ValueError):
        pass
    else:
        try:
            bus = Gio.bus_get_sync(Gio.BusType.SYSTEM)
            reply, inhibitor = bus.call_with_unix_fd_list_sync(
                "org.freedesktop.login1",
                "/org/freedesktop/login1",
                "org.freedesktop.login1.Manager",
                "Inhibit",
                GLib.Variant("(ssss)", (what, "Dotwave", why, "block")),
                GLib.VariantType.new("(h)"),
                Gio.DBusCallFlags.NONE,
                1500,
                None,
                None,
            )
            if inhibitor is None or not 0 <= reply.unpack()[0] < inhibitor.get_length():
                inhibitor = None
        except (GLib.Error, AttributeError, TypeError):
            inhibitor = None
    try:
        yield inhibitor is not None
    finally:
        del inhibitor


def validate_result(data, variant, version):
    if not isinstance(data, dict):
        raise TypeError("Unexpected response from the firmware installer.")
    if "error" in data:
        raise RuntimeError(str(data["error"]))
    if (
        data.get("chip") != "CH582"
        or not isinstance(data.get("bootloader"), str)
        or not data["bootloader"]
        or data.get("marker") not in ("A", "B", "unknown")
    ):
        raise RuntimeError("The installer did not confirm a CH582 bootloader.")
    result = {key: data[key] for key in ("chip", "bootloader", "marker")}
    if type(data.get("board")) is int and 0 <= data["board"] <= 255:
        result["board"] = data["board"]
    if variant:
        if (
            data.get("verified") is not True
            or not isinstance(data.get("rebooted"), bool)
            or data.get("variant") != variant
            or data.get("version") != version
            or type(data.get("bytes")) is not int
            or data["bytes"] <= 0
        ):
            raise RuntimeError("The installer did not verify the selected image.")
        result.update({key: data[key] for key in ("verified", "rebooted", "variant", "version", "bytes")})
    return result


def invoke(run, variant, digest, version, exchange, progress):
    errors = []
    contacted = False

    @EXCHANGE
    def transfer(request, length, reply, capacity, timeout):
        nonlocal contacted
        contacted = True
        try:
            return exchange(request, length, reply, capacity, timeout)
        except Exception as exc:  # noqa: BLE001 - never unwind through C
            errors.append(str(exc))
            return -1

    @PROGRESS
    def stage(label, fraction):
        if label and 0 <= fraction <= 1:
            progress(label.decode("utf-8", errors="replace"), fraction)

    output = (c.c_uint8 * 4096)()
    try:
        size = run(
            int(bool(variant)),
            variant.encode("ascii"),
            digest.encode("ascii"),
            transfer,
            stage,
            output,
            len(output),
        )
        if not 0 < size <= len(output):
            raise RuntimeError("Firmware installer returned no valid result.")
        # A reboot may end the last USB read before it can reply. Only the
        # adapter can attest that verification completed before that disconnect.
        return validate_result(json.loads(bytes(output[:size])), variant, version)
    except (TypeError, ValueError, RuntimeError) as exc:
        message = str(exc)
        if errors:
            message += " " + errors[0]
        if variant and contacted:
            message += " If the badge no longer starts, re-enter ISP mode for recovery."
        raise RuntimeError(message) from exc


class Firmware:
    """A status snapshot permits only explicitly selected, unchanged attachments."""

    def __init__(self, approve=None):
        self.approve = approve
        self.targets = {}

    def status(self):
        self.targets.clear()
        badges, loaders, count = isp_usb.inventory()
        result = {"available": True, "badges": badges, "loaders": [loader.describe() for loader in loaders]}
        try:
            engine()
            isp_usb.libusb()
        except RuntimeError as exc:
            result.update(available=False, reason=str(exc))
        if not badges and count == 1 and len(loaders) == 1:
            self.targets = {loaders[0].id: loaders[0]}
        if not isp_usb.rule_installed():
            result["prepareCommand"] = isp_usb.PREPARE
        if count and badges and result["available"]:
            result.update(available=False, reason=isp_usb.MIXED_DEVICES)
        elif count and count != len(loaders):
            result.update(
                available=False,
                reason="Disconnect other WCH devices. Expected one bootloader with bulk endpoints 02 and 82.",
            )
        return result

    def handle(self, request, progress):
        op = request["op"]
        if op == "firmwareStatus":
            return self.status()
        if op not in ("firmwareProbe", "firmwareFlash"):
            raise ValueError("Unknown firmware operation.")
        device_id = request.get("deviceId")
        loader = self.targets.get(device_id) if isinstance(device_id, str) else None
        if loader is None:
            raise RuntimeError("Connect exactly one badge in ISP mode and scan again.")
        flash = op == "firmwareFlash"
        variant = digest = version = ""
        if flash:
            variant, digest = request.get("variant"), request.get("sha256")
            if request.get("confirm") != "FLASH":
                raise ValueError("Type FLASH to confirm installation.")
            version = bundled(variant, digest)
        run = engine()
        isp_usb.require_sole(loader)
        if not loader.describe()["writable"]:
            raise PermissionError("Grant USB bootloader access for this connection, then scan again.")
        with inhibit_sleep() if flash else nullcontext() as inhibited:
            if flash:
                if not self.approve or not self.approve(loader, f"{version} for {variant}", inhibited):
                    raise RuntimeError("Installation cancelled. No firmware was written.")
                # A flash attempt uses up the scan, including on an I/O failure.
                self.targets.clear()
            with isp_usb.transport(loader) as exchange:
                return invoke(run, variant, digest, version, exchange, progress)
