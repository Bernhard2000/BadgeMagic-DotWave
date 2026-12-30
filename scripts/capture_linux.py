"""Capture the running Qt application with the demo in an isolated profile."""

import argparse
import json
import os
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def capture(output, profile_dir):
    for folder in ("XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_CONFIG_HOME"):
        os.environ[folder] = profile_dir
    os.environ["QT_QPA_PLATFORM"] = "offscreen"
    os.environ["QTWEBENGINE_CHROMIUM_FLAGS"] = "--disable-gpu"
    sys.path.insert(0, str(ROOT / "linux"))
    import window
    from PyQt6.QtTest import QTest

    app = window.QApplication([sys.argv[0]])
    app.setApplicationName("DotwavePictures")
    profile = window.QWebEngineProfile("studio", app)
    studio = window.Studio(ROOT / "dist", profile)
    studio.resize(1344, 940)
    studio.show()

    def wait(expression):
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            result = []
            studio.page.runJavaScript(expression, result.append)
            while not result and time.monotonic() < deadline:
                QTest.qWait(8)
            if result and result[0]:
                return
            QTest.qWait(50)
        raise RuntimeError("Not ready: " + expression)

    def click(selector, index=0):
        wait(f"""(() => {{
            const el = document.querySelectorAll({json.dumps(selector)})[{index}];
            if (!el || el.disabled) return false;
            el.click(); return true
        }})()""")
        QTest.qWait(100)

    def by_name(name):
        wait(f"""(() => {{
            const name = {json.dumps(name)};
            const el = [...document.querySelectorAll('button')].find(
                b => b.textContent.trim() === name || b.getAttribute('aria-label') === name);
            if (!el || el.disabled) return false;
            el.click(); return true
        }})()""")
        QTest.qWait(100)

    def close():
        click('dialog[open] [aria-label="Close"]')
        wait("!document.querySelector('dialog[open]')")

    def grab(name):
        wait("(document.activeElement?.blur(), document.fonts.status === 'loaded')")
        QTest.qWait(420)
        wait("document.getAnimations().every(a => !(a instanceof CSSTransition))")
        path = output / (name + ".png")
        if not studio.view.grab().save(str(path)):
            raise RuntimeError(f"Unable to save {path}")
        print(path)

    output.mkdir(parents=True, exist_ok=True)
    try:
        wait("document.querySelector('#message')?.value.includes('HELLO')")
        wait("!!window.dotwaveReceive")
        grab("editor")
        click(".tab-art")
        wait("document.querySelectorAll('.art-tile').length > 20")
        grab("clipart")
        close()
        click(".slot-main", 1)
        wait("document.querySelectorAll('.film-frame').length === 8")
        grab("animation")
        click(".tab-draw")
        wait("!!document.querySelector('.matrix.editable')")
        studio.resize(1344, 1100)
        grab("drawing")
        studio.resize(1344, 940)
        click(".slot-main", 0)
        by_name("Long text")
        by_name("Try a sample")
        wait("document.querySelector('#story')?.value.length > 1000")
        grab("long-text")
        close()
        by_name("QR codes")
        wait("!!document.querySelector('.code-status.verified')")
        grab("codes")
        # Feed this exact LED canvas through the same file input as a photograph.
        wait("""(() => {
            const canvas = document.querySelector('.code-board canvas')
            canvas.toBlob(blob => window.previewFile = new File([blob], 'leds.png', {type: 'image/png'}))
            return true
        })()""")
        wait("window.previewFile?.size > 0")
        by_name("Read photo")
        wait("""(() => {
            const input = document.querySelector('.code-welcome input[type=file]')
            if (!input) return false
            const data = new DataTransfer()
            data.items.add(window.previewFile)
            input.files = data.files
            input.dispatchEvent(new Event('change', {bubbles:true}))
            return true
        })()""")
        by_name("Calibrate LED badge")
        by_name("Full image")
        wait("""document.querySelector('[aria-label="Decoded text"]')?.value === 'HELLO'""")
        grab("reader")
        close()
        by_name("Live display")
        by_name("New Year")
        wait("!!document.querySelector('.party')")
        by_name("Last minute")
        grab("new-year")
        by_name("Scores")
        by_name("Add to team 1")
        by_name("Add to team 1")
        by_name("Add to team 2")
        grab("scores")
        close()
        by_name("Templates")
        grab("templates")
        close()
        by_name("Play")
        grab("play")
        close()
        by_name("Connect badge")
        by_name("Firmware")
        wait("document.querySelector('.firmware .fw-scan')?.disabled === false")
        grab("firmware")
        click(".fw-start")
        grab("firmware-helper")
        by_name("Back")
        if (ROOT / "build/native/linux/libdotwave_isp.so").is_file():
            by_name("Prepare install")
            click(".fw-choices button", 1)
            by_name("2 buttons")
            by_name("KEY2 at top")
            wait("document.querySelector('.fw-file b')?.textContent.includes('key2-top')")
            # Illustrative hardware choice only. Leave the acknowledgment off.
            grab("firmware-board")
    finally:
        studio.shutdown()
        studio.close()
        app.processEvents()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "build/progress")
    with tempfile.TemporaryDirectory() as profile_dir:
        capture(parser.parse_args().out, profile_dir)
