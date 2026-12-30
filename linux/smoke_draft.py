"""Verify offline edits across three real, short-lived Qt application processes."""

import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

SET_VALUE = """
    function type(value) {
        const area = document.querySelector('#story') || document.querySelector('#message')
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(area, value)
        area.dispatchEvent(new Event('input', { bubbles: true }))
        return area.value === value
    }
"""
OPEN_READER = """(() => {
    const b = [...document.querySelectorAll('button')].find(el => el.textContent.trim() === 'Long text')
    if (!b) return false
    b.click()
    return true
})()"""
READY = "!!document.querySelector('#message') && !!window.dotwaveReceive"
RESTORED = """document.querySelector('#message')?.value === 'Last edit'"""

STEPS = {
    "edit": [
        READY,
        "(() => {" + SET_VALUE + "return type('Last edit')})()",
    ],
    "save": [
        READY,
        RESTORED,
        """(document.querySelector('[aria-label="Project menu"]').click(), true)""",
        """(() => {
            const button = [...document.querySelectorAll('button')].find(
                b => b.textContent.trim().startsWith('Saved projects'))
            if (!button) return false
            button.click()
            return true
        })()""",
        """!!document.querySelector('.store-copy button:enabled')""",
        """(document.querySelector('.store-copy button').click(), true)""",
        """!!document.querySelector('dialog[open] form button[type=submit]')""",
        """(document.querySelector('dialog[open] form button[type=submit]').click(), true)""",
        """!!document.querySelector('.record')""",
        """(document.querySelector('dialog [aria-label="Close"]').click(), true)""",
        OPEN_READER,
        "!!document.querySelector('#story')",
        "(() => {" + SET_VALUE + "return type('Long text draft. '.repeat(4000))})()",
    ],
    "check": [
        READY,
        RESTORED,
        OPEN_READER,
        """document.querySelector('#story')?.value === 'Long text draft. '.repeat(4000)""",
        """(document.querySelector('dialog [aria-label="Close"]').click(), true)""",
        """(window.dispatchEvent(new KeyboardEvent('keydown', {key:'p', ctrlKey:true})), true)""",
        """document.querySelector('.record-name b')?.textContent === 'My first badge'""",
    ],
}


def launch(stage):
    import window
    from PyQt6.QtCore import QTimer

    app = window.QApplication([sys.argv[0]])
    app.setApplicationName("DotwaveDraftSmoke")
    profile = window.QWebEngineProfile("studio", app)
    studio = window.Studio(ROOT / "dist", profile)
    app.aboutToQuit.connect(studio.shutdown)
    steps = list(STEPS[stage])

    def run():
        studio.page.runJavaScript(steps[0], done)

    def done(ready):
        if ready is True:
            steps.pop(0)
        if steps:
            QTimer.singleShot(20, run)
        else:
            # Close in the callback, well before either debounced autosave runs.
            studio.close()

    studio.show()
    QTimer.singleShot(50, run)
    QTimer.singleShot(9000, app.quit)
    app.exec()
    if steps:
        sys.exit(f"Draft test {stage} failed at {steps[0]}")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        launch(sys.argv[1])
    else:
        with tempfile.TemporaryDirectory() as profile_dir:
            env = dict(os.environ, QT_QPA_PLATFORM="offscreen", QTWEBENGINE_CHROMIUM_FLAGS="--disable-gpu")
            for folder in ("XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_CONFIG_HOME"):
                env[folder] = profile_dir
            for stage in STEPS:
                subprocess.run([sys.executable, __file__, stage], env=env, check=True, timeout=18)
        print("Qt · message, long text and named project survived immediate close and relaunch")
