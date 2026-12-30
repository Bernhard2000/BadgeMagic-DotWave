"""Play a show from the built editor to a memory-only Bluetooth badge with the window closed."""

import argparse
import os
import sys
import tempfile
import time
from contextlib import nullcontext
from itertools import pairwise
from pathlib import Path
from unittest.mock import patch

import bluez
from test_bluez import FakeBlueZ


class Badge(FakeBlueZ):
    """Record when each packet arrived. The link can be interrupted."""

    def __init__(self):
        super().__init__()
        self.packets = []
        self.reachable = True

    def write(self, target, packet, timeout=5):
        if not self.reachable:
            raise TimeoutError("Badge out of range")
        super().write(target, packet, timeout)
        self.packets.append((time.time(), target, packet))

    def pictures(self, since=0):
        return [p for p in self.packets if p[2][0] == 3 and p[0] >= since]


def tools(studio):
    from PyQt6.QtTest import QTest

    def until(check, seconds=8):
        limit = time.monotonic() + seconds
        while time.monotonic() < limit:
            if result := check():
                return result
            QTest.qWait(15)
        raise AssertionError("Timed out")

    def page(expression):
        def check():
            results = []
            studio.page.runJavaScript(expression, results.append)
            limit = time.monotonic() + 3
            while not results and time.monotonic() < limit:
                QTest.qWait(8)
            return results and results[0]

        return until(check)

    def click(text, scope="document"):
        page(f"""(() => {{
            const button = [...{scope}.querySelectorAll('button')].find(b => !b.disabled &&
                (b.textContent.trim() === '{text}' || b.getAttribute('aria-label') === '{text}'))
            if (!button) return false
            button.click()
            return true
        }})()""")

    page("!!document.querySelector('#message') && !!window.dotwaveReceive")
    return until, page, click


def read_on(window, start, badge):
    """A long text continues in the tray, waits for its badge and is found again at the same column."""
    from PyQt6.QtTest import QTest

    studio = start()
    until, page, click = tools(studio)
    click("Long text")
    click("Try a sample")
    click("Live BLE")
    page("!!document.querySelector('.device-results .choice[aria-pressed=true]')")
    click("Start live display")
    page("document.querySelector('.reader-running')?.textContent.includes('Playing on the badge')")
    until(lambda: len(badge.pictures()) > 20)
    studio.close()
    until(lambda: not studio.isVisible())
    assert studio.tray.isVisible() and studio.pause_text.isVisible()
    count = len(badge.pictures())
    QTest.qWait(3000)
    assert len(badge.pictures()) > count + 30
    badge.reachable = False
    until(lambda: studio.worker.show_request({"op": "showStatus"})["state"] == "reconnecting")
    QTest.qWait(1500)
    badge.reachable = True
    count = len(badge.pictures())
    until(lambda: len(badge.pictures()) > count + 20)
    studio.toggle_pause()
    until(lambda: studio.pause_text.text() == "Resume")
    QTest.qWait(300)
    count = len(badge.pictures())
    QTest.qWait(1200)
    assert len(badge.pictures()) <= count + 1
    studio.toggle_pause()
    until(lambda: len(badge.pictures()) > count + 20)

    # Each new picture must be the one before, moved by exactly one column.
    pictures = [packet[1:] for _, _, packet in badge.pictures()]
    seen = [a for a, b in zip(pictures, [None, *pictures], strict=False) if a != b]
    moved = [a for a, b in pairwise(seen) if a[2:] != b[:-2]]
    assert len(seen) > 100 and not moved, (len(seen), len(moved))
    print(f"Qt · {len(seen)} text columns in the tray, across a lost badge and a pause, none skipped")

    studio.stop_and_quit()
    until(lambda: studio.allow_close and not studio.isVisible())
    studio.shutdown()
    at = studio.worker.show.status()["at"]
    # A restart is a new process, so the old page must be gone before the next one opens.
    gone = []
    studio.destroyed.connect(lambda: gone.append(True))
    studio.deleteLater()
    until(lambda: gone)
    studio = start()
    until, page, click = tools(studio)
    click("Long text")
    place = round(at / 75)
    page(f"document.querySelector('[aria-label=\"Position in section\"]')?.value === '{place}'")
    print(f"Qt · the next start continues at column {place}, where the badge stopped")
    studio.quitting = studio.allow_close = True
    studio.shutdown()
    studio.close()


def exercise(window, studio, badge):
    from PyQt6.QtTest import QTest

    until, page, click = tools(studio)
    page("!!document.querySelector('#message') && !!window.dotwaveReceive")
    click("Live display")
    click("New Year", "document.querySelector('dialog[open]')")
    click("Choose badge")
    page("!!document.querySelector('.device-results .choice[aria-pressed=true]')")
    click("Rehearse midnight")
    click("Start broadcast")
    page("document.querySelector('.live-state')?.textContent.includes('Live · LSLED')")
    until(lambda: badge.pictures())
    # Everything for the next hours must be queued before the editor may fall asleep.
    until(lambda: studio.worker.show_request({"op": "showStatus"})["until"] > (time.time() + 7200) * 1000)

    studio.close()
    until(lambda: not studio.isVisible())
    assert studio.tray.isVisible() and studio.worker.showing
    hidden = time.time()
    QTest.qWait(5000)
    assert len(badge.pictures(hidden)) > 4 and len({p[2] for p in badge.pictures(hidden)}) > 4
    print(f"Qt · window closed to the tray, {len(badge.pictures(hidden))} frames followed in five seconds")

    badge.reachable = False
    until(lambda: studio.worker.show_request({"op": "showStatus"})["state"] == "reconnecting")
    badge.reachable = True
    back = time.time()
    until(lambda: badge.pictures(back))
    print("Qt · the hidden show rejoined after the badge came back into range")

    name = f"dotwave-smoke-{os.getpid()}"
    assert not window.already_open(name)
    server = window.listen(name, studio)
    assert window.already_open(name)
    until(studio.isVisible)
    server.close()
    assert studio.worker.showing and not studio.tray.isVisible()
    print("Qt · a second launch brought the running window back")

    studio.close()
    until(lambda: not studio.isVisible())
    studio.stop_and_quit()
    until(lambda: studio.allow_close and not studio.isVisible())
    studio.shutdown()
    assert not studio.worker.is_alive()
    assert badge.packets[-1][1:] == ("f057", b"\x02\x01")
    kinds = {(target, packet[:2] if packet[0] == 2 else packet[:1]) for _, target, packet in badge.packets}
    assert kinds == {("f057", b"\x02\0"), ("f057", b"\x02\x01"), ("f057", b"\x03")}, kinds
    print(f"Qt · stopped from the tray. All {len(badge.packets)} packets were RAM-only live commands")


def run(directory, temp):
    for name in ("XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_CONFIG_HOME"):
        os.environ[name] = str(temp)
    os.environ["QT_QPA_PLATFORM"] = "offscreen"
    os.environ["QTWEBENGINE_CHROMIUM_FLAGS"] = "--disable-gpu"
    import devices
    import window

    app = window.QApplication([sys.argv[0]])
    app.setApplicationName("DotwaveShowTest")
    app.setQuitOnLastWindowClosed(False)
    profile = window.QWebEngineProfile("studio", app)
    badge = Badge()
    found = [{"id": "ble:/dev", "name": "LSLED", "detail": "Test badge", "writable": True}]
    with (
        patch.object(bluez, "connection", side_effect=lambda: nullcontext(badge)),
        patch.object(bluez, "scan_ble", return_value=found),
        patch.object(devices, "scan_usb", return_value=[]),
        patch.object(window.QSystemTrayIcon, "isSystemTrayAvailable", return_value=True),
        patch.object(window.ScreenLock, "set", return_value=False),
    ):
        studio = window.Studio(directory, profile)
        studio.show()
        try:
            exercise(window, studio, badge)
        finally:
            studio.shutdown()
            studio.close()
            app.processEvents()

        def start():
            again = window.Studio(directory, profile)
            again.show()
            return again

        badge.packets.clear()
        read_on(window, start, badge)
        kinds = {packet[:2] if packet[0] == 2 else packet[:1] for _, _, packet in badge.packets}
        assert kinds == {b"\x02\0", b"\x02\x01", b"\x03"}, kinds


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--editor", type=Path, default=Path(__file__).resolve().parents[1] / "dist")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        run(args.editor.resolve(), Path(tmp))
