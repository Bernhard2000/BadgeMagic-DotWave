"""Offscreen desktop bridge and save test with an isolated Qt profile."""

import json
import os
from pathlib import Path
import sys
import tempfile
from unittest.mock import patch


def smoke(root):
    for name in ("XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_CONFIG_HOME"):
        os.environ[name] = str(root)
    os.environ["QT_QPA_PLATFORM"] = "offscreen"
    os.environ["QTWEBENGINE_CHROMIUM_FLAGS"] = "--disable-gpu"

    from PyQt6.QtCore import QTimer, QUrl
    import window

    (root / "index.html").write_text("""
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' qrc:">
        <script src="qrc:///qtwebchannel/qwebchannel.js"></script>
        <script src="./studio.js"></script>
    """)
    (root / "studio.js").write_text("""
        const events = []
        window.dotwaveReceive = e => {
            events.push(e)
            if (events.length === 4) document.title = JSON.stringify(events)
        }
        localStorage.setItem("dotwave-smoke", "offline")
        new QWebChannel(qt.webChannelTransport, channel => {
            const post = msg => channel.objects.Dotwave.postMessage(JSON.stringify(msg))
            post({id:"info",op:"info"})
            post({id:"scan",op:"scan",kind:"usb"})
            post({id:"save",op:"save",name:"../../design.bin",data:"AQID"})
            post({id:"unknown",op:"unknown"})
        })
    """)
    app = window.QApplication([sys.argv[0]])
    app.setApplicationName("DotwaveSmoke")
    profile = window.QWebEngineProfile("studio", app)
    assert not profile.isOffTheRecord()
    output = root / "export.bin"
    with (patch("devices.scan_usb", return_value=[]),
          patch.object(window.QFileDialog, "getSaveFileName", return_value=(str(output), "")) as dialog):
        studio = window.Studio(root, profile)
        app.aboutToQuit.connect(studio.shutdown)
        studio.page.titleChanged.connect(lambda title: app.quit() if title.startswith("[{") else None)
        studio.show()
        QTimer.singleShot(8000, app.quit)
        app.exec()
        events = {item["id"]: item for item in json.loads(studio.page.title())}
        assert events["info"]["result"]["platform"] == "linux"
        assert events["scan"]["result"] == []
        assert events["save"]["result"] is True and output.read_bytes() == bytes([1, 2, 3])
        assert Path(dialog.call_args.args[2]).name == "design.bin"
        assert ".." not in Path(dialog.call_args.args[2]).parts
        assert "error" in events["unknown"]
        assert not studio.page.acceptNavigationRequest(QUrl("https://example.org"), None, True)
        assert not studio.page.acceptNavigationRequest(QUrl.fromLocalFile(str(output)), None, True)
        assert not studio.page.acceptNavigationRequest(studio.page.index, None, False)
    print("Qt WebEngine · offline bridge, scan, save and navigation checks passed")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as path:
        smoke(Path(path))
