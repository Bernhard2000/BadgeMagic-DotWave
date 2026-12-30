"""Play pre-rendered live frames at their wall-clock times, independent of the editor window.

The editor queues timestamped frames well ahead. The player always picks the frame
that is due now. A slow radio or a lost connection therefore skips frames and never
delays a countdown. A paced show, such as a long text, has its own clock instead. It
waits for the badge, so no column of the text is lost.
"""

import threading
import time
from contextlib import ExitStack, suppress

from bluez import live
from devices import Cancellation, decode

FRAME = 88
REFRESH = 5  # The badge keeps the last picture, but notice a lost link promptly.
STARVED = 120  # Keep the last picture this long if the editor stops supplying frames.
ABSENT = 1800  # A text has no end time. Stop looking for its badge after this long.
MAX_FRAMES = 20_000
MAX_CUES = 80_000
MAX_SPAN = 12 * 3600
MAX_QUEUED = 600_000


def number(value, low, high):
    if type(value) is not int or not low <= value <= high:
        raise ValueError("Invalid live schedule.")
    return value


class Cues:
    """A time-ordered queue of frames. Times are seconds since the epoch, or since the start of a text."""

    def __init__(self):
        self.items = []
        self.position = 0
        self.current = None
        self.at = None
        self.until = 0
        self.last = False

    def add(self, request):
        start = number(request.get("from"), 0, 2**53) / 1000
        end = number(request.get("to"), 0, 2**53) / 1000
        if not 0 < end - start <= MAX_SPAN:
            raise ValueError("Invalid live schedule.")
        raw = decode(request.get("frames"), MAX_FRAMES * FRAME)
        times, order = request.get("times"), request.get("order")
        # A scrolling text is one strip. Each cue names its first column instead of a frame.
        unit = 2 if request.get("scroll") is True else FRAME
        if (
            len(raw) < FRAME
            or len(raw) % unit
            or any(high > 7 for high in raw[1::2])
            or not isinstance(times, list)
            or not isinstance(order, list)
            or not 1 <= len(times) <= MAX_CUES
            or len(times) != len(order)
        ):
            raise ValueError("Invalid live schedule.")
        highest = (len(raw) - FRAME) // unit
        cues, previous = [], -1
        for offset, index in zip(times, order, strict=True):
            if number(offset, 0, MAX_SPAN * 1000) <= previous:
                raise ValueError("Invalid live schedule.")
            previous = offset
            cues.append((start + offset / 1000, raw, number(index, 0, highest) * unit))
        if cues[-1][0] >= end:
            raise ValueError("Invalid live schedule.")
        del self.items[: self.position]
        self.position = 0
        if request.get("replace") is True:
            self.items = [cue for cue in self.items if cue[0] < start]
        elif self.items and self.items[-1][0] >= start:
            raise ValueError("Live frames must be queued in order.")
        if len(self.items) + len(cues) > MAX_QUEUED:
            raise ValueError("Too many live frames are waiting.")
        self.items += cues
        self.until = end
        self.last = request.get("last") is True

    def due(self, now):
        """Return the picture to show now and when the next one starts."""
        while self.following is not None and self.following <= now:
            self.advance()
        return self.current, self.following

    @property
    def following(self):
        return self.items[self.position][0] if self.position < len(self.items) else None

    def advance(self):
        self.at, strip, first = self.items[self.position]
        self.current = strip[first : first + FRAME]
        self.position += 1


class Show:
    """Driven by the device worker. Other threads only queue frames, ask for status or stop."""

    def __init__(self, request, connect=live, clock=time.time):
        self.title = str(request.get("title") or "Live display")[:80]
        self.tag = str(request.get("tag") or "")[:40]
        self.device = request["deviceId"]
        self.pin = request.get("pin")
        self.connect = connect
        self.clock = clock
        self.lock = threading.Lock()
        self.cancelled = Cancellation()
        self.cues = Cues()
        self.session = ExitStack()
        self.send = None
        self.state = "connecting"
        self.error = ""
        self.sent = None
        self.sent_at = 0
        self.failures = 0
        self.retry_at = 0
        self.lost_at = 0
        self.started = clock()
        self.paced = request.get("paced") is True
        self.paused = False
        self.offset = None  # Between the clock and the time of a text. None while it waits.

    def open(self):
        self.send = self.session.enter_context(self.connect(self.device, self.cancelled, self.pin))
        self.state = "playing"
        self.error = ""
        self.sent = None
        self.failures = 0

    def close(self):
        self.send = None
        self.session.close()

    def queue(self, request):
        with self.lock:
            if self.state == "ended" or self.cancelled.is_set():
                raise RuntimeError("Live display has ended. Start a new session.")
            self.cues.add(request)

    def status(self):
        with self.lock:
            return {
                "state": self.state,
                "title": self.title,
                "tag": self.tag,
                "deviceId": self.device,
                "until": round(self.cues.until * 1000),
                "at": round((self.cues.at or 0) * 1000),
                "paced": self.paced,
                "paused": self.paused,
                "error": self.error,
            }

    def pause(self, enabled):
        with self.lock:
            self.paused = self.paced and enabled

    def stop(self):
        self.cancelled.set()

    def end(self, error=""):
        with suppress(Exception):
            self.close()
        with self.lock:
            self.state = "ended"
            self.error = error

    def lost(self, reason):
        # Keep the clock running and rejoin at whatever is due by then.
        with suppress(Exception):
            self.close()
        if not self.failures:
            self.lost_at = self.clock()
        self.failures += 1
        with self.lock:
            self.state = "reconnecting"
            self.error = str(reason) or "Connection lost."
        self.retry_at = self.clock() + min(20, 2 ** min(self.failures, 5))

    def pace(self, now):
        """Return the time of a text. It stands still during a pause or without a badge."""
        cues = self.cues
        if self.paused or self.send is None:
            self.offset = None
            return cues.at or 0
        if self.offset is None:
            start = cues.following if cues.at is None else cues.at
            if start is None:
                return 0
            self.offset = now - start
        if cues.at is not None:
            # The system clock may be corrected backwards.
            self.offset = min(self.offset, now - cues.at)
        before, following = cues.at, cues.following
        if following is not None and following <= now - self.offset:
            # Show every column. Make up for one late step at most, so the pace stays even.
            cues.advance()
            step = 0 if before is None else following - before
            self.offset = max(self.offset, now - following - step)
        return now - self.offset

    def step(self):
        """Do the work that is due. Return seconds to wait, or None once finished."""
        if self.cancelled.is_set():
            self.end()
            return None
        now = self.clock()
        with self.lock:
            if self.paced:
                place = self.pace(now)
                picture, following = self.cues.current, self.cues.following
            else:
                place = now
                picture, following = self.cues.due(now)
            until, last = self.cues.until, self.cues.last
        if until and last and place >= until:
            self.end()
            return None
        if self.paced and self.send is None and now - self.lost_at >= ABSENT:
            self.end("The badge did not come back.")
            return None
        if (place - until if until else now - self.started) >= STARVED:
            self.end("The editor stopped supplying frames.")
            return None
        if self.send is None:
            # The system clock may be corrected backwards while waiting.
            if 0 < self.retry_at - now <= 20:
                return min(1, self.retry_at - now)
            try:
                self.open()
            except Exception as exc:  # noqa: BLE001 - every transport failure is retried
                self.lost(exc)
                return 0 if self.cancelled.is_set() else 1
            return 0
        if picture is not None and (picture != self.sent or not 0 <= now - self.sent_at < REFRESH):
            try:
                self.send(b"\x03" + picture)
            except Exception as exc:  # noqa: BLE001
                self.lost(exc)
                return 0 if self.cancelled.is_set() else 1
            self.sent, self.sent_at = picture, now
        if following is None or self.paused:
            return 1
        now = self.clock()
        return max(0, min(1, following - (now - self.offset if self.offset is not None else now)))
