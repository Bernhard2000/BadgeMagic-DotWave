"""Offscreen WebChannel test of the ISP worker, dialogs and simulated transfers."""

import json
import os
import sys
import tempfile
import threading
import time
from contextlib import contextmanager, nullcontext
from pathlib import Path
from unittest.mock import patch

import bluez
import isp_usb
from test_bluez import FakeBlueZ
from test_firmware import DIGEST, PROBE, RESULT, VARIANT, FakeBootloader

import firmware


def exercise(studio, fake, release):
    from PyQt6.QtCore import QTimer
    from PyQt6.QtTest import QTest
    from PyQt6.QtWidgets import QApplication, QMessageBox

    def wait_for(expression):
        limit = time.monotonic() + 8
        while time.monotonic() < limit:
            replies = []
            studio.page.runJavaScript(expression, replies.append)
            while not replies and time.monotonic() < limit:
                QTest.qWait(15)
            if replies and replies[0] is not None:
                return replies[0]
            QTest.qWait(15)
        raise TimeoutError(f"No reply for {expression}")

    def post(id_, op, **args):
        msg = json.dumps(dict(id=id_, op=op, **args))
        studio.page.runJavaScript(f"post({msg})")

    def reply(id_):
        return wait_for(f"events.find(e => e.id === '{id_}' && e.progress === undefined)")

    prompts = []
    buttons = QMessageBox.StandardButton

    def answer():
        box = QApplication.activeModalWidget()
        if isinstance(box, QMessageBox) and box.isVisible():
            prompts.append((box.text(), box.defaultButton() == box.button(buttons.No)))
            box.button(buttons.No if len(prompts) == 1 else buttons.Yes).click()

    timer = QTimer(studio)
    timer.timeout.connect(answer)
    timer.start(20)
    wait_for("window.post ? true : null")
    post("nearby", "scan", kind="ble")
    bluetooth = reply("nearby")["result"][0]["id"]
    post("revision", "firmwareBle", deviceId=bluetooth)
    assert reply("revision")["result"] == {"version": "v0.2-0-g8e11ff4"}
    post("status", "firmwareStatus")
    status = reply("status")["result"]
    assert status["available"] and len(status["loaders"]) == 1
    assert fake.events == []
    target = status["loaders"][0]["id"]
    post("probe", "firmwareProbe", deviceId=target)
    assert reply("probe")["result"] == PROBE
    assert not prompts and fake.events[-1] == "close"
    fake.events.clear()
    args = {"deviceId": target, "variant": VARIANT, "sha256": DIGEST, "confirm": "FLASH"}
    post("deny", "firmwareFlash", **args)
    assert "cancelled" in reply("deny")["error"] and fake.events == []
    post("install", "firmwareFlash", **args)
    progress = wait_for("events.find(e => e.id === 'install' && e.progress !== undefined)")
    assert progress == {"id": "install", "stage": "Checking chip", "progress": 0.125}
    assert len(prompts) == 2
    for message, default_no in prompts:
        assert default_no and "could not block system sleep" in message and VARIANT in message
        assert str(fake.file) in message
    assert studio.worker.installing
    assert not studio.close() and studio.isVisible()
    post("other", "firmwareBle", deviceId=bluetooth)
    assert "busy" in reply("other")["error"]
    post("cancel", "cancel", requestId="install")
    assert reply("cancel")["result"] is False
    release.set()
    assert reply("install")["result"] == RESULT
    assert not studio.worker.installing
    assert fake.events == ["open", "claim", 2, 130, "release", "unwrap", "exit", "close"]
    post("repeat", "firmwareFlash", **args)
    assert "scan again" in reply("repeat")["error"] and len(prompts) == 2
    timer.stop()


def run(root):
    for name in ("XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_CONFIG_HOME"):
        os.environ[name] = str(root)
    os.environ["QT_QPA_PLATFORM"] = "offscreen"
    os.environ["QTWEBENGINE_CHROMIUM_FLAGS"] = "--disable-gpu"

    import window

    (root / "index.html").write_text("""
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' qrc:">
        <script src="qrc:///qtwebchannel/qwebchannel.js"></script>
        <script src="./studio.js"></script>
    """)
    (root / "studio.js").write_text("""
        const events = []
        window.dotwaveReceive = event => events.push(event)
        new QWebChannel(qt.webChannelTransport, channel => {
            window.post = msg => channel.objects.Dotwave.postMessage(JSON.stringify(msg))
        })
    """)
    app = window.QApplication([sys.argv[0]])
    app.setApplicationName("DotwaveFirmwareTest")
    profile = window.QWebEngineProfile("studio", app)
    release = threading.Event()
    fake = FakeBootloader(root)
    remote = FakeBlueZ()
    transfer = fake.libusb_bulk_transfer
    held = []

    @contextmanager
    def inhibitor():
        held.append(True)
        try:
            yield False
        finally:
            held.pop()

    def hold_first_write(*args):
        if held:
            assert release.wait(10)
        return transfer(*args)

    with (
        patch.object(bluez, "scan_ble", return_value=[{"id": "ble:/dev"}]),
        patch.object(bluez, "connection", return_value=nullcontext(remote)),
        patch.object(firmware, "engine", lambda: fake.run),
        patch.object(firmware, "inhibit_sleep", inhibitor),
        patch.object(isp_usb, "SYSFS", root),
        patch.object(isp_usb, "USBFS", root / "dev"),
        patch.object(isp_usb, "os", fake.bootloader_os()),
        patch.object(isp_usb, "libusb", lambda: fake),
        patch.object(fake, "libusb_bulk_transfer", hold_first_write),
        patch.object(window.ScreenLock, "set", return_value=False),
    ):
        studio = window.Studio(root, profile)
        studio.show()
        try:
            exercise(studio, fake, release)
            assert not held
            assert remote.calls == ["Connect", "read:2a26", "Disconnect"] and not remote.writes
        finally:
            release.set()
            studio.shutdown()
            studio.close()
            app.processEvents()
            assert not studio.worker.is_alive()
    print(
        "Qt · Bluetooth revision, ISP probe, native decline and approval, progress and exclusivity passed"
    )


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        run(Path(tmp))
