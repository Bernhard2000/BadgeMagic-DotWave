"""Full Qt + packaged Rust CH582 installer smoke test, backed by in-memory USB only."""

import ctypes
import json
import os
import sys
import tempfile
import time
from contextlib import nullcontext
from pathlib import Path
from unittest.mock import patch

import devices
import isp_usb
from test_firmware import VARIANT, FakeBootloader

import firmware

# The editor offers the newest version first. The library sends whole blocks of 1 KB.
RELEASE = json.loads((Path(__file__).resolve().parents[1] / "firmware/catalog.json").read_text())[
    "releases"
][0]
BLOCKS = -(-next(i["bytes"] for i in RELEASE["images"] if i["variant"] == VARIANT) // 1024)


class SimulatedCH582(FakeBootloader):
    def __init__(self, base):
        super().__init__(base)
        self.reply = None
        self.commands = []
        self.written = bytearray()
        self.verified = 0

    def libusb_bulk_transfer(self, handle, endpoint, data, size, moved, timeout):
        assert handle.value == 12 and 0 < timeout <= 5000
        if endpoint == 0x02:
            assert self.reply is None and 3 <= size <= 64
            request = bytes(data[:size])
            assert len(request) == 3 + request[1]
            op = request[0]
            self.commands.append(op)
            payload = self.respond(op, request)
            self.reply = bytes([op, 0, len(payload), 0]) + payload
            moved._obj.value = size
        else:
            assert endpoint == 0x82 and self.reply and len(self.reply) <= size == 64
            ctypes.memmove(data, self.reply, len(self.reply))
            moved._obj.value = len(self.reply)
            self.reply = None
        return 0

    def respond(self, op, request):
        if op == 0xA1:
            return bytes([0x82, 0x16])
        if op == 0xA7:
            if request[3] == 7:
                return bytes([7]) + bytes(13)
            assert request[3] == 0x1F
            return bytes([0x1F]) + bytes(13) + bytes([0, 2, 4, 0]) + bytes(8)
        if op == 0xAB:
            if request[3:] == bytes([0, 3, 0, 0, 4, 0]):
                return b"\x04\x00\x01\0\0\xaa"
            assert request[3:] == bytes([0, 0, 0, 0, 4, 0])
            return b"\x04\x00WAN\0"
        if op == 0xA3:
            return bytes([0x82])
        if op == 0xA4:
            assert 0xA8 in self.commands
            assert int.from_bytes(request[3:], "little") == BLOCKS + 1
        elif op in (0xA5, 0xA6):
            # Check order and compare exactly what the library sent back for verification.
            assert 0xA4 in self.commands
            address = int.from_bytes(request[3:7], "little")
            chunk = request[8:]
            if op == 0xA5:
                assert address == len(self.written)
                self.written.extend(chunk)
            else:
                assert address == self.verified
                assert self.written[address : address + len(chunk)] == chunk
                self.verified += len(chunk)
        elif op == 0xA2:
            assert self.verified == len(self.written) == BLOCKS * 1024
        else:
            assert op == 0xA8
        return bytes(2)


def exercise(studio, device):
    from PyQt6.QtCore import QTimer
    from PyQt6.QtTest import QTest
    from PyQt6.QtWidgets import QApplication, QMessageBox

    def wait(expression, timeout=10):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            reply = []
            studio.page.runJavaScript(expression, reply.append)
            while not reply and time.monotonic() < deadline:
                QTest.qWait(8)
            if reply and reply[0]:
                return reply[0]
            QTest.qWait(18)
        raise TimeoutError(expression)

    def click(selector):
        wait(f"""(() => {{
            const el = document.querySelector('{selector}');
            if (!el || el.disabled) return false;
            el.click(); return true;
        }})()""")

    def press(name):
        wait(f"""(() => {{
            const el = Array.from(document.querySelectorAll('dialog[open] button'))
                .find(btn => btn.textContent.trim() === '{name}' && !btn.disabled);
            if (!el) return false;
            el.click(); return true;
        }})()""")

    wait("!!window.dotwaveReceive && !!document.querySelector('.connection')")
    click(".connection")
    press("Firmware")
    wait("document.querySelector('.fw-identities')?.innerText.includes('ISP mode detected')")
    assert device.commands == []
    # The helper checks a waiting bootloader by itself. That only reads.
    click(".fw-start")
    wait("document.querySelector('.fw-report')?.innerText.includes('44 × 11')")
    assert set(device.commands) == {0xA1, 0xA7, 0xAB} and device.events[-1] == "close"
    device.commands.clear()
    press("Prepare install")
    click(".fw-choices button:nth-child(2)")
    press("2 buttons")
    press("Standard")
    click(".fw-check input")
    press("Review")
    click(".fw-check input")
    wait("""(() => {
        const input = document.querySelector('.fw-confirm input');
        if(!input || input.disabled) return false;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'FLASH');
        input.dispatchEvent(new Event('input',{bubbles:true}));
        return true;
    })()""")
    wait("!document.querySelector('.firmware button.destructive')?.disabled")
    assert device.commands == []
    prompts = []
    buttons = QMessageBox.StandardButton

    def confirm():
        box = QApplication.activeModalWidget()
        if not isinstance(box, QMessageBox) or not box.isVisible():
            return
        expected = (
            str(device.file) in box.text()
            and VARIANT in box.text()
            and box.defaultButton() == box.button(buttons.No)
            and not prompts
        )
        prompts.append(expected)
        box.button(buttons.Yes if expected else buttons.No).click()

    timer = QTimer(studio)
    timer.timeout.connect(confirm)
    timer.start(20)
    try:
        press("Install")
        wait("document.querySelector('.fw-meter progress')?.value > 0")
        assert studio.worker.installing
        wait("document.querySelector('.fw-center')?.innerText.includes('Firmware verified')", 25)
        assert prompts == [True] and device.commands[-1] == 0xA2
        assert device.commands.count(0xAB) == 2
        assert device.commands[: device.commands.index(0xA8)].count(0xAB) == 2
        assert device.verified == len(device.written) == BLOCKS * 1024
        assert device.events[-4:] == ["release", "unwrap", "exit", "close"]
        assert not studio.worker.installing
        print(
            f"Qt · bundled installer verified {device.verified:,} padded bytes in "
            f"{len(device.commands):,} simulated USB exchanges"
        )
    finally:
        timer.stop()


def run(root):
    for name in ("XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_CONFIG_HOME"):
        os.environ[name] = str(root)
    os.environ["QT_QPA_PLATFORM"] = "offscreen"
    os.environ["QTWEBENGINE_CHROMIUM_FLAGS"] = "--disable-gpu"
    import window

    app = window.QApplication([sys.argv[0]])
    app.setApplicationName("DotwaveInstallerTest")
    profile = window.QWebEngineProfile("studio", app)
    fake = SimulatedCH582(root)
    # Patch device discovery, system permission checks and the USB library before
    # constructing the real editor. The fake rejects every path except its own.
    with (
        patch.object(devices, "scan_usb", return_value=[]),
        patch.object(isp_usb, "SYSFS", root),
        patch.object(isp_usb, "USBFS", root / "dev"),
        patch.object(isp_usb, "os", fake.bootloader_os()),
        patch.object(isp_usb, "libusb", lambda: fake),
        patch.object(firmware, "inhibit_sleep", lambda: nullcontext(True)),
        patch.object(window.ScreenLock, "set", return_value=False),
    ):
        studio = window.Studio(Path(__file__).resolve().parents[1] / "dist", profile)
        studio.show()
        try:
            exercise(studio, fake)
        finally:
            studio.shutdown()
            studio.close()
            app.processEvents()
            assert not studio.worker.is_alive()


if __name__ == "__main__":
    if not firmware.ADAPTER.is_file():
        raise SystemExit("Build the Linux firmware installer and the shared editor first.")
    with tempfile.TemporaryDirectory() as tmp:
        run(Path(tmp))
