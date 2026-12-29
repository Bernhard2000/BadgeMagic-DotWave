"""Run the built editor through its real Qt bridge with a memory-only HID badge."""

import argparse
import os
import stat
import struct
import sys
import tempfile
import time
from functools import partial
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import bluez
import devices


class TestBadge:
    """Replace only the hidraw/sysfs boundary, leaving packet handling untouched."""

    def __init__(self, root):
        entry = root / "hidraw4"
        entry.mkdir()
        hid = root / "usb" / "0003:0416:5020.0100"
        hid.mkdir(parents=True)
        (entry / "device").symlink_to(hid)
        (entry / "dev").write_text("244:4")
        (hid.parent / "bInterfaceClass").write_text("03")
        (hid / "report_descriptor").write_bytes(
            bytes.fromhex("0600ff0901a101090215002600ff750895408106090215002600ff750895409106c0")
        )
        (hid / "uevent").write_text(f"HID_ID={devices.HID_ID}\nHID_NAME=Dotwave test badge")
        self.path = root / "dev/hidraw4"
        self.path.parent.mkdir()
        self.path.touch()
        self.mode = "success"
        self.cancel = None
        self.transfers = []
        self.closed = 0

    def open(self, path, flags):
        assert path == self.path and flags & os.O_NOFOLLOW
        assert self.closed == len(self.transfers)
        self.transfers.append([])
        return 42

    def write(self, fd, data):
        assert fd == 42 and len(data) == 65 and data[0] == 0
        self.transfers[-1].append(data[1:])
        if self.mode == "short":
            return 64
        if self.mode == "cancel" and len(self.transfers[-1]) == 2:
            # Leave one report pending until the UI has shown progress and the
            # cancellation request has crossed QWebChannel to the real worker.
            assert self.cancel.wait(6), "Cancellation never reached the native worker"
        return len(data)

    def close(self, fd):
        assert fd == 42
        self.closed += 1

    def system(self):
        return SimpleNamespace(
            access=os.access,
            W_OK=os.W_OK,
            O_WRONLY=os.O_WRONLY,
            O_CLOEXEC=os.O_CLOEXEC,
            O_NOFOLLOW=os.O_NOFOLLOW,
            makedev=os.makedev,
            open=self.open,
            write=self.write,
            close=self.close,
            fstat=lambda fd: SimpleNamespace(st_mode=stat.S_IFCHR, st_rdev=os.makedev(244, 4)),
        )


def check_demo(program, reports):
    # The demo contains "HELLO ♥", Midnight skyline and "STAY CURIOUS ✦".
    assert program[:11] == b"wang\0\0\0\0\x50\x65\x51"
    assert struct.unpack_from(">8H", program, 16) == (6, 48, 11, 0, 0, 0, 0, 0)
    assert program[64:75] == bytes.fromhex("00008b8a8afb8a8a8b0000")
    assert len(program) == 779 and len(reports) == 13
    # Compare against the actual Binary export across every message, excluding
    # the six-byte timestamp, which can tick between the two UI actions.
    sent = b"".join(reports)
    assert sent[:38] == program[:38] and sent[44:] == program[44:].ljust(832 - 44, b"\0")


def exercise(studio, badge, exported):
    from PyQt6.QtTest import QTest

    def wait_for(expression, seconds=8):
        limit = time.monotonic() + seconds
        while time.monotonic() < limit:
            results = []
            studio.page.runJavaScript(expression, results.append)
            while not results and time.monotonic() < limit:
                QTest.qWait(8)
            if results and results[0]:
                return results[0]
            QTest.qWait(15)
        raise AssertionError(f"Timed out waiting for {expression}")

    def click(text):
        wait_for(f"""(() => {{
            const button = Array.from(document.querySelectorAll('dialog[open] button'))
                .find(b => !b.disabled && (b.textContent.trim() === '{text}' ||
                            b.getAttribute('aria-label') === '{text}'))
            if (!button) return false
            button.click()
            return true
        }})()""")

    badge.cancel = studio.worker.cancelled
    wait_for("document.querySelector('.connection')?.textContent.includes('Dotwave test badge')")
    assert not badge.transfers
    wait_for("(document.querySelector('.send').click(), true)")
    wait_for("document.querySelector('.device-results')?.innerText.includes('Dotwave test badge')")
    click("Scan again")
    wait_for("!!document.querySelector('.device-results .choice[aria-pressed=true]')")
    assert not badge.transfers
    click("Export binary program")
    wait_for("!!document.querySelector('dialog[open] .send-row')")
    limit = time.monotonic() + 3
    while not exported.is_file() and time.monotonic() < limit:
        QTest.qWait(10)
    program = exported.read_bytes()
    assert not badge.transfers

    badge.mode = "short"
    click("Send now")
    wait_for("document.querySelector('.transfer-log')?.innerText.includes('Incomplete USB report')")
    assert badge.closed == 1 and len(badge.transfers[0]) == 1
    print("Qt · scan and export made no writes, short USB report displayed a retryable error")

    badge.mode = "cancel"
    click("Send now")
    wait_for("document.querySelector('.transfer-log progress')?.value > 0")
    click("Cancel transfer")
    wait_for("document.querySelector('.transfer-log')?.innerText.includes('Transfer cancelled')")
    assert badge.closed == 2 and len(badge.transfers[1]) == 2
    print("Qt · UI progress, WebChannel cancellation and native closure confirmed")

    badge.mode = "success"
    click("Send now")
    wait_for("document.querySelector('.success')?.innerText.includes('Transfer complete')")
    wait_for("document.querySelector('.success')?.innerText.includes('832 bytes sent over USB')")
    assert badge.closed == 3 and len(badge.transfers) == 3
    check_demo(program, badge.transfers[2])
    click("Done")
    wait_for("!document.querySelector('dialog[open]')")
    print("Qt · retry sent the 779-byte demo in 13 padded reports, matching Binary export")


def run(directory, temp):
    for name in ("XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_CONFIG_HOME"):
        os.environ[name] = str(temp)
    os.environ["QT_QPA_PLATFORM"] = "offscreen"
    os.environ["QTWEBENGINE_CHROMIUM_FLAGS"] = "--disable-gpu"
    import window

    app = window.QApplication([sys.argv[0]])
    app.setApplicationName("DotwaveTransferTest")
    profile = window.QWebEngineProfile("studio", app)
    exported = temp / "demo.bin"
    badge = TestBadge(temp)
    fake_sysfs = partial(devices.usb_badges, temp, temp / "dev")
    with (
        patch.object(devices, "os", badge.system()),
        patch.object(devices, "usb_badges", fake_sysfs),
        patch.object(bluez, "connection", side_effect=AssertionError("Bluetooth disabled in test")),
        patch.object(window.ScreenLock, "set", return_value=False),
        patch.object(window.QFileDialog, "getSaveFileName", return_value=(str(exported), "")),
    ):
        studio = window.Studio(directory, profile)
        studio.show()
        try:
            exercise(studio, badge, exported)
        finally:
            studio.shutdown()
            studio.close()
            app.processEvents()
            assert not studio.worker.is_alive()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--editor", type=Path, default=Path(__file__).resolve().parents[1] / "dist")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        run(args.editor.resolve(), Path(tmp))
