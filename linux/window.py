"""Offline desktop editor. Only the packaged main page gets a WebChannel."""

import json
import os
import sys
import threading
from dataclasses import dataclass, field
from pathlib import Path

from devices import decode
from PyQt6.QtCore import (
    QByteArray,
    QIODevice,
    QObject,
    QSaveFile,
    QSettings,
    QStandardPaths,
    Qt,
    QTimer,
    QUrl,
    pyqtSignal,
    pyqtSlot,
)
from PyQt6.QtGui import QColor, QIcon
from PyQt6.QtNetwork import QLocalServer, QLocalSocket
from PyQt6.QtWebChannel import QWebChannel
from PyQt6.QtWebEngineCore import (
    QWebEnginePage,
    QWebEngineProfile,
    QWebEngineSettings,
    QWebEngineUrlRequestInterceptor,
)
from PyQt6.QtWebEngineWidgets import QWebEngineView
from PyQt6.QtWidgets import (
    QApplication,
    QFileDialog,
    QMainWindow,
    QMenu,
    QMessageBox,
    QSystemTrayIcon,
)
from worker import DeviceWorker

VERSION = "1.1.0"


class LocalAssets(QWebEngineUrlRequestInterceptor):
    def __init__(self, directory, parent):
        super().__init__(parent)
        self.allowed = {
            QUrl.fromLocalFile(str(directory / name)).toString()
            for name in ("index.html", "studio.css", "studio.js", "icon.svg")
            if not (directory / name).is_symlink()
        }
        self.allowed.add("qrc:///qtwebchannel/qwebchannel.js")

    def interceptRequest(self, info):
        url = info.requestUrl()
        if url.scheme() not in ("blob", "data") and url.toString() not in self.allowed:
            info.block(True)


class EditorPage(QWebEnginePage):
    def __init__(self, profile, parent, index):
        super().__init__(profile, parent)
        self.index = QUrl.fromLocalFile(str(index))
        self.setBackgroundColor(QColor("#141518"))
        attributes = QWebEngineSettings.WebAttribute
        for attribute in (
            attributes.JavascriptCanOpenWindows,
            attributes.LocalContentCanAccessRemoteUrls,
            attributes.DnsPrefetchEnabled,
            attributes.NavigateOnDropEnabled,
            attributes.HyperlinkAuditingEnabled,
        ):
            self.settings().setAttribute(attribute, False)
        self.settings().setAttribute(attributes.LocalStorageEnabled, True)

    def acceptNavigationRequest(self, url, navigation_type, is_main_frame):
        return is_main_frame and url == self.index

    def createWindow(self, window_type):
        return None


def export_file(window, request):
    data = decode(request.get("data"), 16 * 1024 * 1024)
    name = Path(str(request.get("name", "dotwave"))).name
    if name in ("", ".", "..") or any(ord(char) < 32 for char in name):
        name = "dotwave"
    folder = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.DownloadLocation)
    path, _ = QFileDialog.getSaveFileName(window, "Save from Dotwave", str(Path(folder) / name))
    if not path:
        return False
    output = QSaveFile(path)
    if (
        not output.open(QIODevice.OpenModeFlag.WriteOnly)
        or output.write(data) != len(data)
        or not output.commit()
    ):
        raise OSError(output.errorString())
    return True


class ScreenLock:
    """Best-effort freedesktop screensaver inhibition, released on exit."""

    cookie = None

    def set(self, enabled):
        if enabled == (self.cookie is not None):
            return True
        try:
            from gi.repository import Gio, GLib
        except (ImportError, ValueError):
            return False
        try:
            bus = Gio.bus_get_sync(Gio.BusType.SESSION)
            method = "Inhibit" if enabled else "UnInhibit"
            args = (
                GLib.Variant("(ss)", ("Dotwave", "Live LED display"))
                if enabled
                else GLib.Variant("(u)", (self.cookie,))
            )
            interface = "org.freedesktop.ScreenSaver"
            result = bus.call_sync(
                interface,
                "/org/freedesktop/ScreenSaver",
                interface,
                method,
                args,
                None,
                Gio.DBusCallFlags.NONE,
                1000,
                None,
            )
            self.cookie = result.unpack()[0] if enabled else None
            return True
        except GLib.Error:
            return False


def last_text():
    try:
        return json.loads(QSettings().value("text")) | {"state": "ended"}
    except (TypeError, ValueError):
        return {"state": "idle"}


class Bridge(QObject):
    def __init__(self, window):
        super().__init__(window)
        self.window = window

    @pyqtSlot(str)
    def postMessage(self, raw):
        request_id = None
        try:
            request = json.loads(raw)
            request_id = request.get("id")
            if not isinstance(request_id, str) or not 1 <= len(request_id) <= 128:
                return
            op = request.get("op")
            if op == "firmwareFlash" and (self.window.save_attempt is not None or self.window.allow_close):
                raise RuntimeError("The window is closing. Reopen Dotwave to install firmware.")
            if op in (
                "scan",
                "write",
                "liveStart",
                "liveStop",
                "liveFrame",
                "showStart",
                "firmwareStatus",
                "firmwareBle",
                "firmwareProbe",
                "firmwareFlash",
            ):
                self.window.worker.submit(request)
                return
            if op == "info":
                result = {"platform": "linux", "version": VERSION}
            elif op == "save":
                result = export_file(self.window, request)
            elif op in ("showQueue", "showStatus", "showPause", "showStop"):
                result = self.window.worker.show_request(request)
                if result == {"state": "idle"}:
                    result = last_text()
            elif op == "cancel":
                result = self.window.worker.cancel(request.get("requestId"))
            elif op == "awake":
                result = self.window.screen_lock.set(request.get("enabled") is True)
            else:
                raise ValueError("Unknown Dotwave operation.")
            self.window.reply({"id": request_id, "result": result})
        except Exception as exc:  # noqa: BLE001 - an uncaught Qt slot exception can terminate the app
            if isinstance(request_id, str):
                self.window.reply({"id": request_id, "error": str(exc)})


@dataclass
class Approval:
    path: Path
    image: str
    inhibited: bool
    done: threading.Event = field(default_factory=threading.Event)
    allowed: bool = False


class Studio(QMainWindow):
    install_requested = pyqtSignal(object)
    received = pyqtSignal(object)
    live_ended = pyqtSignal()
    show_changed = pyqtSignal()

    def __init__(self, directory, profile):
        super().__init__()
        self.setWindowTitle("Dotwave · Badge studio")
        self.setWindowIcon(QIcon(str(directory / "icon.svg")))
        self.resize(1280, 840)
        self.setMinimumSize(360, 420)
        self.restoreGeometry(QSettings().value("geometry", QByteArray()))
        self.assets = LocalAssets(directory, profile)
        profile.setUrlRequestInterceptor(self.assets)
        self.view = QWebEngineView(self)
        self.view.setContextMenuPolicy(Qt.ContextMenuPolicy.NoContextMenu)
        self.setCentralWidget(self.view)
        self.page = EditorPage(profile, self.view, directory / "index.html")
        self.view.setPage(self.page)
        self.screen_lock = ScreenLock()
        self.received.connect(self.reply)
        self.live_ended.connect(lambda: self.screen_lock.set(False))
        self.install_requested.connect(self.confirm_install)
        self.show_changed.connect(self.update_tray)
        self.tray = None
        self.quitting = False
        self.worker = DeviceWorker(
            self.received.emit, self.live_ended.emit, self.ask_install, self.show_changed.emit
        )
        self.worker.start()
        self.channel = QWebChannel(self.page)
        self.bridge = Bridge(self)
        self.channel.registerObject("Dotwave", self.bridge)
        self.page.setWebChannel(self.channel)
        self.allow_close = False
        self.save_attempt = None
        self.view.load(self.page.index)

    @pyqtSlot(object)
    def reply(self, payload):
        if self.page.url() == self.page.index:
            self.page.runJavaScript(f"window.dotwaveReceive?.({json.dumps(payload, allow_nan=False)})")

    def ask_install(self, loader, image, inhibited):
        # Called from the device worker. Only the GUI thread opens a dialog.
        ticket = Approval(loader.path, image, inhibited)
        self.install_requested.emit(ticket)
        while not ticket.done.wait(0.1):
            if self.worker.closing.is_set():
                return False
        return ticket.allowed and not self.worker.closing.is_set()

    @pyqtSlot(object)
    def confirm_install(self, ticket):
        try:
            if self.worker.closing.is_set() or self.allow_close or self.save_attempt is not None:
                return
            warning = (
                f"Install FOSSASIA {ticket.image} on {ticket.path}?\n\n"
                "This erases the current firmware. You may be unable to restore it. "
                "A wrong board selection can leave your badge unusable.\n\n"
            )
            if not ticket.inhibited:
                warning += "Dotwave could not block system sleep. "
            warning += "Keep the computer awake, powered and connected until installation finishes."
            buttons = QMessageBox.StandardButton
            answer = QMessageBox.warning(
                self, "Install badge firmware?", warning, buttons.Yes | buttons.No, buttons.No
            )
            ticket.allowed = answer == buttons.Yes
        finally:
            ticket.done.set()

    def continue_hidden(self):
        """Keep a live show on the badge after its window is closed."""
        if self.tray is None:
            if not QSystemTrayIcon.isSystemTrayAvailable():
                self.showMinimized()
                return
            self.tray = QSystemTrayIcon(self.windowIcon(), self)
            menu = QMenu(self)
            menu.addAction("Open Dotwave", self.reopen)
            self.pause_text = menu.addAction("Pause", self.toggle_pause)
            menu.addAction("Stop show and quit", self.stop_and_quit)
            self.tray.setContextMenu(menu)
            self.tray.activated.connect(
                lambda reason: reason == QSystemTrayIcon.ActivationReason.Trigger and self.reopen()
            )
        self.tray.show()
        self.update_tray()
        self.page.runJavaScript("window.dispatchEvent(new Event('dotwave-save', {cancelable:true}))")
        self.hide()
        self.tray.showMessage(
            "Your badge keeps playing",
            "Open Dotwave from the tray to change or stop it.",
            self.windowIcon(),
            6000,
        )

    def reopen(self):
        if self.tray:
            self.tray.hide()
        self.showNormal()
        self.raise_()
        self.activateWindow()

    def toggle_pause(self):
        paused = self.worker.show_request({"op": "showStatus"}).get("paused")
        self.worker.show_request({"op": "showPause", "paused": not paused})

    def stop_and_quit(self):
        # A badge out of reach may need a moment to let go. Shutdown waits for the worker.
        self.quitting = True
        self.worker.show_request({"op": "showStop"})
        self.reopen()
        self.close()

    @pyqtSlot()
    def update_tray(self):
        status = self.worker.show_request({"op": "showStatus"})
        if self.tray:
            words = {"playing": "Live", "reconnecting": "Reconnecting", "ended": "Finished"}
            word = "Paused" if status.get("paused") else words.get(status["state"], "Live")
            self.tray.setToolTip(f"Dotwave · {word}")
            self.pause_text.setText("Resume" if status.get("paused") else "Pause")
            self.pause_text.setVisible(status.get("paced", False))
        if status["state"] == "ended" and self.tray and self.tray.isVisible() and not self.quitting:
            # The person already closed this window. Bring it back only to report a problem.
            self.reopen()
            if not status["error"]:
                self.close()

    def closeEvent(self, event):
        if self.worker.installing:
            event.ignore()
            return
        if self.worker.showing and not self.allow_close and not self.quitting:
            event.ignore()
            self.continue_hidden()
            return
        if self.allow_close:
            super().closeEvent(event)
            return
        event.ignore()
        if self.save_attempt is not None:
            return
        pending = self.worker.pending
        if pending and pending[1] == "write":
            buttons = QMessageBox.StandardButton
            choice = QMessageBox.warning(
                self,
                "Transfer in progress",
                "Close Dotwave and interrupt the transfer? The badge may need the full program sent again.",
                buttons.Close | buttons.Cancel,
                buttons.Cancel,
            )
            if choice != buttons.Close:
                return
        # Destruction of a WebEngine view need not dispatch pagehide. Get the
        # draft into local storage before letting Qt end the application.
        self.view.setEnabled(False)
        attempt = self.save_attempt = object()
        QTimer.singleShot(4000, lambda: self.finish_close(attempt, False))
        self.page.runJavaScript(
            "window.dispatchEvent(new Event('dotwave-save', {cancelable:true}))",
            lambda saved: QTimer.singleShot(0, lambda: self.finish_close(attempt, saved is True)),
        )

    def finish_close(self, attempt, saved):
        if self.allow_close or attempt is not self.save_attempt:
            return
        self.save_attempt = None
        if not saved:
            buttons = QMessageBox.StandardButton
            choice = QMessageBox.warning(
                self,
                "Draft not saved",
                "Dotwave could not confirm the last save. Cancel to export your work or close anyway.",
                buttons.Close | buttons.Cancel,
                buttons.Cancel,
            )
            if choice != buttons.Close:
                self.quitting = False
                self.view.setEnabled(True)
                return
        self.allow_close = True
        self.close()

    def shutdown(self):
        self.allow_close = True
        self.save_attempt = None
        QSettings().setValue("geometry", self.saveGeometry())
        self.worker.stop()
        self.screen_lock.set(False)
        self.worker.join(timeout=None if self.worker.installing else 8)
        # The editor may sleep while a text plays. Tell it next time where the text stopped.
        if self.worker.show and self.worker.show.paced:
            QSettings().setValue("text", json.dumps(self.worker.show.status()))


def already_open(name):
    """Bring back a window that is hidden behind a running show instead of opening a second one."""
    socket = QLocalSocket()
    socket.connectToServer(name)
    found = socket.waitForConnected(300)
    if found:
        socket.disconnectFromServer()
    return found


def listen(name, window):
    server = QLocalServer(window)
    server.setSocketOptions(QLocalServer.SocketOption.UserAccessOption)
    # Nobody answered, so a socket with this name was left behind by a crash.
    QLocalServer.removeServer(name)

    def opened():
        while connection := server.nextPendingConnection():
            connection.disconnected.connect(connection.deleteLater)
            window.reopen()

    server.newConnection.connect(opened)
    server.listen(name)
    return server


def run(directory):
    app = QApplication([sys.argv[0]])
    app.setApplicationName("Dotwave")
    app.setOrganizationName("Dotwave")
    app.setApplicationVersion(VERSION)
    app.setDesktopFileName("dotwave")
    instance = f"dotwave-{os.getuid()}"
    if already_open(instance):
        return 0
    profile = QWebEngineProfile("studio", app)
    window = Studio(directory, profile)
    app.aboutToQuit.connect(window.shutdown)
    listen(instance, window)
    window.show()
    return app.exec()
