"""Read-only USB inventory and a narrowly scoped WCH bootloader transport."""

import ctypes as c
import os
import re
import stat
import struct
from contextlib import ExitStack, contextmanager
from dataclasses import dataclass
from pathlib import Path

SYSFS = Path("/sys/bus/usb/devices")
USBFS = Path("/dev/bus/usb")
RULES = tuple(Path(root) / "udev/rules.d" for root in ("/etc", "/run", "/usr/lib", "/lib"))
RULE = 'SUBSYSTEM=="usb", ATTR{idVendor}=="4348", ATTR{idProduct}=="55e0", TAG+="uaccess"'
# The bootloader leaves after about ten seconds. That is too short for a password prompt.
PREPARE = (
    f"echo '{RULE}' | sudo tee /etc/udev/rules.d/71-dotwave-bootloader.rules "
    "&& sudo udevadm control --reload-rules"
)
RECONNECT = "The USB bootloader changed or disconnected. Enter ISP mode and scan again."
MIXED_DEVICES = (
    "A normal badge and a separate bootloader are connected. Leave only the intended badge attached."
)


def attribute(node, name):
    return (node / name).read_text(errors="replace").strip()


def optional(node, name):
    try:
        return attribute(node, name)
    except OSError:
        return ""


def identify(node):
    """Report only the firmware hint. Never return the raw USB serial."""
    maker = optional(node, "manufacturer")
    product = optional(node, "product")
    name = " ".join(filter(None, (maker, product))) or "USB badge"
    item = {"name": name, "detail": f"0416:5020 · USB {node.name}", "family": "unknown"}
    if "fossasia" in maker.casefold() or product.casefold() == "led badge magic":
        item["family"] = "open"
        version = re.search(
            r"\bfw:\s*(v?[0-9]+(?:\.[0-9]+){1,3}(?:[-+][a-zA-Z0-9._-]{1,24})?)(?:\s|$)",
            optional(node, "serial"),
        )
        if version:
            item["version"] = version[1]
    elif maker.casefold() == "wch.cn" and product.casefold() == "ch583":
        item["family"] = "stock"
    return item


def bulk_interface(node):
    matches = []
    for interface in node.glob(f"{node.name}:*"):
        # Check both endpoints on the same active interface. Never change its alt setting.
        endpoints = {addr: interface / f"ep_{addr}" for addr in ("02", "82")}
        if all(
            path.is_dir()
            and attribute(path, "bEndpointAddress").lower() == addr
            and attribute(path, "bmAttributes") == "02"
            for addr, path in endpoints.items()
        ):
            matches.append(int(attribute(interface, "bInterfaceNumber"), 16))
    if len(matches) != 1 or not 0 <= matches[0] <= 255:
        raise ValueError("Expected one WCH bulk interface with endpoints 02 and 82.")
    return matches[0]


@dataclass(frozen=True)
class Loader:
    port: str
    instance: int
    bus: int
    address: int
    interface: int
    rdev: int

    @property
    def path(self):
        return USBFS / f"{self.bus:03}" / f"{self.address:03}"

    @property
    def id(self):
        return f"isp:{self.port}:{self.address}:{self.instance}"

    def describe(self):
        writable = os.access(self.path, os.R_OK | os.W_OK)
        result = {
            "id": self.id,
            "name": "WCH USB bootloader",
            "detail": f"{self.path} · 4348:55e0 · USB {self.port}",
            "writable": writable,
        }
        if not writable:
            # All interpolated values are checked decimal numbers or a numeric USB
            # topology. Authenticate before the checks, not after a password delay.
            node = SYSFS / self.port
            result["accessCommand"] = (
                f"sudo -v && grep -Fxq 4348 {node}/idVendor && grep -Fxq 55e0 {node}/idProduct "
                f'&& test "$(stat -Lc %i {node})" = {self.instance} '
                f"&& grep -Fxq {self.bus} {node}/busnum && grep -Fxq {self.address} {node}/devnum "
                f'&& test "$(stat -Lc %t:%T {self.path})" = bd:{os.minor(self.rdev):x} '
                f'&& sudo -n setfacl -m "u:$(id -u):rw-" {self.path}'
            )
        return result


def rule_installed():
    for folder in RULES:
        try:
            for path in folder.glob("*.rules"):
                text = path.read_text(errors="replace").lower()
                if any(
                    "4348" in line and "55e0" in line and not line.lstrip().startswith("#")
                    for line in text.splitlines()
                ):
                    return True
        except OSError:
            continue
    return False


def inventory():
    badges, loaders, count = [], [], 0
    for node in sorted(SYSFS.iterdir()):
        if not re.fullmatch(r"[0-9]+-[0-9]+(?:\.[0-9]+)*", node.name):
            continue
        try:
            identity = attribute(node, "idVendor"), attribute(node, "idProduct")
            if identity == ("0416", "5020"):
                badges.append(identify(node))
            elif identity == ("4348", "55e0"):
                count += 1
                instance = node.stat().st_ino
                bus, address = int(attribute(node, "busnum")), int(attribute(node, "devnum"))
                if not 1 <= bus <= 255 or not 1 <= address <= 127 or not node.name.startswith(f"{bus}-"):
                    continue
                major, minor = map(int, attribute(node, "dev").split(":"))
                if major != 189 or minor != (bus - 1) * 128 + address - 1:
                    continue
                loader = Loader(
                    node.name, instance, bus, address, bulk_interface(node), os.makedev(major, minor)
                )
                if node.stat().st_ino == instance:
                    loaders.append(loader)
        except (OSError, ValueError):
            continue  # Disconnected, malformed, or missing endpoints.
    return badges, loaders, count


def require_sole(loader):
    badges, current, count = inventory()
    if badges and count:
        raise RuntimeError(MIXED_DEVICES)
    if count > 1:
        raise RuntimeError("Disconnect other WCH bootloaders, leave one badge attached and scan again.")
    if count != 1 or current != [loader]:
        raise RuntimeError(RECONNECT)


def libusb():
    """Only these libusb-1.0 entry points are used. No reset or driver detachment."""
    ptr, integer, byte = c.c_void_p, c.c_int, c.c_ubyte
    try:
        lib = c.CDLL("libusb-1.0.so.0")
        for name, result, args in (
            ("init", integer, [c.POINTER(ptr)]),
            ("exit", None, [ptr]),
            ("wrap_sys_device", integer, [ptr, c.c_ssize_t, c.POINTER(ptr)]),
            ("close", None, [ptr]),
            ("get_device", ptr, [ptr]),
            ("get_device_descriptor", integer, [ptr, c.POINTER(byte)]),
            ("claim_interface", integer, [ptr, integer]),
            ("release_interface", integer, [ptr, integer]),
            ("bulk_transfer", integer, [ptr, byte, c.POINTER(byte), integer, c.POINTER(integer), c.c_uint]),
        ):
            fn = getattr(lib, "libusb_" + name)
            fn.argtypes, fn.restype = args, result
        return lib
    except (OSError, AttributeError) as error:
        raise RuntimeError("Install libusb 1.0.23 or later to use the USB bootloader.") from error


def checked(code, action):
    if code < 0:
        detail = {-3: "permission denied", -4: "badge disconnected", -6: "interface busy", -7: "timed out"}
        raise OSError(f"{action} failed ({detail.get(code, f'libusb {code}')}).")


@contextmanager
def transport(loader):
    """Wrap the checked usbfs descriptor, never libusb's first matching VID/PID."""
    lib = libusb()
    require_sole(loader)
    with ExitStack() as stack:
        try:
            fd = os.open(loader.path, os.O_RDWR | os.O_CLOEXEC | os.O_NOFOLLOW)
        except PermissionError as exc:
            raise PermissionError(
                "Grant USB bootloader access for this connection, then scan again."
            ) from exc
        stack.callback(os.close, fd)
        info = os.fstat(fd)
        if not stat.S_ISCHR(info.st_mode) or info.st_rdev != loader.rdev:
            raise RuntimeError(RECONNECT)
        context, handle = c.c_void_p(), c.c_void_p()
        checked(lib.libusb_init(c.byref(context)), "USB setup")
        stack.callback(lib.libusb_exit, context)
        checked(lib.libusb_wrap_sys_device(context, fd, c.byref(handle)), "Opening USB bootloader")
        stack.callback(lib.libusb_close, handle)
        descriptor = (c.c_ubyte * 18)()
        checked(
            lib.libusb_get_device_descriptor(lib.libusb_get_device(handle), descriptor),
            "USB identity check",
        )
        if struct.unpack_from("=HH", descriptor, 8) != (0x4348, 0x55E0):
            raise RuntimeError(RECONNECT)
        require_sole(loader)
        checked(lib.libusb_claim_interface(handle, loader.interface), "Claiming USB bootloader")
        stack.callback(lib.libusb_release_interface, handle, loader.interface)

        def transfer(endpoint, data, size, timeout):
            moved = c.c_int()
            checked(
                lib.libusb_bulk_transfer(handle, endpoint, data, size, c.byref(moved), timeout),
                "USB bootloader transfer",
            )
            return moved.value

        def exchange(request, length, reply, capacity, timeout):
            if not 1 <= length <= 16384 or not capacity or not timeout:
                raise ValueError("Invalid USB bootloader exchange.")
            if transfer(0x02, request, length, timeout) != length:
                raise OSError("Incomplete USB bootloader write.")
            size = min(capacity, 64)
            received = transfer(0x82, reply, size, timeout)
            if not 0 < received <= size:
                raise OSError("Invalid USB bootloader response length.")
            return received

        yield exchange
