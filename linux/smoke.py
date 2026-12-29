"""Offscreen desktop bridge and save test with an isolated Qt profile."""

import argparse
import json
import os
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch


def smoke(root, editor):
    for name in ("XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_CONFIG_HOME"):
        os.environ[name] = str(root)
    os.environ["QT_QPA_PLATFORM"] = "offscreen"
    os.environ["QTWEBENGINE_CHROMIUM_FLAGS"] = "--disable-gpu"

    import window
    from PyQt6.QtCore import QTimer, QUrl

    if editor:
        return check_editor(window, QTimer, editor)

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
    with (
        patch("devices.scan_usb", return_value=[]),
        patch.object(window.QFileDialog, "getSaveFileName", return_value=(str(output), "")) as dialog,
    ):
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


def check_editor(window, timer, directory):
    """Load an actual source, installed or extracted build under the desktop shell."""
    app = window.QApplication([sys.argv[0]])
    app.setApplicationName("DotwaveSmoke")
    profile = window.QWebEngineProfile("studio", app)
    studio = window.Studio(directory, profile)
    app.aboutToQuit.connect(studio.shutdown)
    studio.show()
    ready = False

    def finish(result):
        nonlocal ready
        if result is True:
            ready = True
            app.quit()

    def probe():
        studio.page.runJavaScript(
            """
            Boolean(window.qt?.webChannelTransport &&
                    document.querySelector('#root button') &&
                    document.styleSheets.length && document.fonts.status === 'loaded')
        """,
            finish,
        )

    poll = timer()
    poll.timeout.connect(probe)
    poll.start(150)
    timer.singleShot(12000, app.quit)
    app.exec()
    if not ready:
        sys.exit(f"The packaged editor did not render in Qt WebEngine: {directory}")
    print(f"Qt WebEngine · editor controls, stylesheet, fonts and native transport loaded from {directory}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--editor", type=Path, help="check a built dist/ directory instead of the test page"
    )
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as path:
        smoke(Path(path), args.editor.resolve() if args.editor else None)
