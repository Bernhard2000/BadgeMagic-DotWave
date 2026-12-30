import base64
import queue
import threading
import unittest
from contextlib import contextmanager
from itertools import pairwise
from unittest.mock import patch

from show import Cues, Show
from worker import DeviceWorker

import firmware


def picture(value):
    return bytes([value, 0]) * 44


def chunk(start, values, step=1000, **extra):
    """One frame per step. Times are milliseconds."""
    unique = list(dict.fromkeys(values))
    return {
        "from": start,
        "to": start + len(values) * step,
        "frames": base64.b64encode(b"".join(map(picture, unique))).decode(),
        "times": [i * step for i in range(len(values))],
        "order": [unique.index(v) for v in values],
        **extra,
    }


class CueTests(unittest.TestCase):
    def test_pick_current_frame_and_replace_only_the_future(self):
        cues = Cues()
        cues.add(chunk(10_000, [1, 2, 3, 4]))
        self.assertEqual(cues.due(9.9), (None, 10))
        self.assertEqual(cues.due(10), (picture(1), 11))
        # A late caller jumps to the frame that is due, without the ones it missed.
        self.assertEqual(cues.due(12.5), (picture(3), 13))
        cues.add(chunk(13_000, [9], replace=True, last=True))
        self.assertEqual(cues.due(12.9), (picture(3), 13))
        self.assertEqual(cues.due(13), (picture(9), None))
        self.assertTrue(cues.last)
        with self.assertRaises(ValueError):
            cues.add(chunk(12_000, [1]) | {"times": [0, 0], "order": [0, 0]})

    def test_reject_malformed_schedules(self):
        good = chunk(1000, [1, 2])
        for change in (
            {"from": -1},
            {"to": 1000},
            {"to": 10**15},
            {"from": 1.5},
            {"frames": ""},
            {"frames": base64.b64encode(bytes(87)).decode()},
            {"frames": base64.b64encode(b"\xff" * 88).decode()},
            {"times": [0]},
            {"times": [5, 5]},
            {"times": [0, 2000]},
            {"order": [0, 2]},
            {"order": [0, True]},
        ):
            with self.subTest(change), self.assertRaises(ValueError):
                Cues().add(good | change)


class FakeBadge:
    def __init__(self):
        self.frames = []
        self.fail = False
        self.absent = 0
        self.opened = self.closed = 0

    @contextmanager
    def connect(self, device, cancel, pin):
        if self.absent:
            self.absent -= 1
            raise RuntimeError("Badge out of range")
        self.opened += 1
        try:
            yield self.send
        finally:
            self.closed += 1

    def send(self, data):
        if self.fail:
            self.fail = False
            raise RuntimeError("Link lost")
        self.frames.append(data[1])


class ShowTests(unittest.TestCase):
    def setUp(self):
        self.now = 100.0
        self.badge = FakeBadge()
        self.show = Show({"deviceId": "ble:/x", "title": "Party"}, self.badge.connect, lambda: self.now)
        self.show.open()

    def run_until(self, end):
        while self.now < end:
            wait = self.show.step()
            if wait is None:
                return False
            self.now += max(wait, 0.01)
        return True

    def test_send_changes_once_refresh_and_finish(self):
        self.show.queue(chunk(100_000, [1, 1, 2] + [3] * 9, last=True))
        self.assertFalse(self.run_until(200))
        self.assertEqual(self.badge.frames, [1, 2, 3, 3])
        self.assertAlmostEqual(self.now, 112, delta=0.05)
        self.assertEqual((self.badge.opened, self.badge.closed), (1, 1))
        self.assertEqual(self.show.status()["state"], "ended")
        with self.assertRaises(RuntimeError):
            self.show.queue(chunk(200_000, [1]))

    def test_reconnect_at_the_correct_second(self):
        self.show.queue(chunk(100_000, list(range(60)), last=True))
        self.assertTrue(self.run_until(103.5))
        self.badge.fail, self.badge.absent = True, 2
        self.assertTrue(self.run_until(105))
        self.assertEqual(self.show.status()["state"], "reconnecting")
        self.assertTrue(self.run_until(130))
        self.assertEqual(self.show.status()["state"], "playing")
        self.assertEqual(self.badge.frames[:4], [0, 1, 2, 3])
        resumed = self.badge.frames[4]
        self.assertGreater(resumed, 6)
        self.assertEqual(self.badge.frames[4:], list(range(resumed, 30)))

    def test_stop_and_starvation(self):
        self.show.queue(chunk(100_000, [1]))
        self.assertTrue(self.run_until(215))
        self.assertFalse(self.run_until(230))
        self.assertIn("editor", self.show.status()["error"])
        other = Show({"deviceId": "ble:/x"}, self.badge.connect, lambda: self.now)
        other.open()
        other.stop()
        self.assertIsNone(other.step())
        self.assertEqual(self.badge.opened, self.badge.closed)


def strip(start, first, count, step=50, **extra):
    """A scrolling text. Column n holds the number n, so a picture names its place."""
    columns = b"".join(n.to_bytes(2, "little") for n in range(first, first + count + 43))
    return {
        "from": start,
        "to": start + count * step,
        "frames": base64.b64encode(columns).decode(),
        "times": [i * step for i in range(count)],
        "order": list(range(count)),
        "scroll": True,
        **extra,
    }


class TextTests(unittest.TestCase):
    """A long text must show every column, whatever happens to the link."""

    def setUp(self):
        self.now, self.delay = 1000.0, 0.02
        self.badge = FakeBadge()
        self.shown = []

        def send(data):
            self.now += self.delay
            if self.badge.fail:
                self.badge.fail = False
                raise RuntimeError("Link lost")
            self.assertEqual(len(data), 89)
            self.shown.append((self.now, int.from_bytes(data[1:3], "little")))

        self.badge.send = send
        self.show = Show(
            {"deviceId": "ble:/x", "title": "Long text", "tag": "text-a", "paced": True},
            self.badge.connect,
            lambda: self.now,
        )
        self.show.open()

    def run_until(self, end):
        while self.now < end:
            wait = self.show.step()
            if wait is None:
                return False
            self.now += max(wait, 0.001)
        return True

    def places(self):
        return list(dict.fromkeys(place for _, place in self.shown))

    def test_every_column_at_an_even_pace_across_chunks(self):
        self.show.queue(strip(5000, 100, 100))
        self.show.queue(strip(10_000, 200, 100, last=True))
        self.assertFalse(self.run_until(2000))
        self.assertEqual([p for _, p in self.shown], list(range(100, 300)))
        self.assertAlmostEqual(self.shown[-1][0] - self.shown[0][0], 199 * 0.05, delta=0.05)
        self.assertEqual(self.show.status()["at"], 14_950)

    def test_a_slow_radio_stretches_time_and_never_rushes_afterwards(self):
        self.show.queue(strip(0, 0, 200, last=True))
        self.delay = 0.3
        self.assertTrue(self.run_until(1006))
        self.delay = 0.01
        fast = self.now
        self.assertFalse(self.run_until(2000))
        self.assertEqual([p for _, p in self.shown], list(range(200)))
        later = [t for t, _ in self.shown if t > fast + 0.2]
        self.assertGreater(min(b - a for a, b in pairwise(later)), 0.045)

    def test_a_lost_badge_and_a_pause_hold_the_text(self):
        self.show.queue(strip(0, 0, 200, last=True))
        self.assertTrue(self.run_until(1002))
        self.badge.fail, self.badge.absent = True, 5
        self.assertTrue(self.run_until(1010))
        self.assertEqual(self.show.status()["state"], "reconnecting")
        self.assertFalse(self.run_until(1100))
        self.assertEqual(self.places(), list(range(200)))
        self.assertEqual(self.badge.opened, 2)

    def test_pause_keeps_the_picture_and_the_link(self):
        self.show.queue(strip(0, 0, 200, last=True))
        self.assertTrue(self.run_until(1002))
        self.show.pause(True)
        before = len(self.shown)
        self.assertTrue(self.run_until(1062))
        held = self.shown[before:]
        self.assertEqual(len({p for _, p in held}), 1)
        self.assertGreater(len(held), 9)
        self.assertTrue(self.show.status()["paused"])
        self.show.pause(False)
        self.assertFalse(self.run_until(1200))
        self.assertEqual(self.places(), list(range(200)))

    def test_clock_changes_do_not_move_the_text(self):
        self.show.queue(strip(0, 0, 300, last=True))
        self.assertTrue(self.run_until(1002))
        self.now -= 3600
        self.assertTrue(self.run_until(self.now + 2))
        self.now += 7200
        self.assertFalse(self.run_until(self.now + 60))
        self.assertEqual(self.places(), list(range(300)))

    def test_a_late_editor_and_a_badge_that_stays_away(self):
        self.show.queue(strip(0, 0, 40))
        self.assertTrue(self.run_until(1060))
        self.show.queue(strip(2000, 40, 40))
        self.assertTrue(self.run_until(1070))
        self.assertEqual(self.places(), list(range(80)))
        self.assertFalse(self.run_until(1300))
        self.assertIn("editor", self.show.status()["error"])
        self.setUp()
        self.show.queue(strip(0, 0, 200))
        self.assertTrue(self.run_until(self.now + 2))
        self.badge.fail, self.badge.absent = True, 10_000
        self.assertTrue(self.run_until(self.now + 1700))
        self.assertFalse(self.run_until(self.now + 200))
        self.assertIn("did not come back", self.show.status()["error"])
        self.assertGreater(self.show.status()["at"], 1500)

    def test_strips_are_checked_and_other_shows_cannot_pause(self):
        good = strip(0, 0, 3)
        for change in ({"order": [0, 1, 3]}, {"order": [-1, 0, 1]}, {"frames": good["frames"][:112]}):
            with self.subTest(change), self.assertRaises(ValueError):
                Cues().add(good | change)
        show = Show({"deviceId": "ble:/x"}, self.badge.connect, lambda: self.now)
        show.pause(True)
        self.assertFalse(show.status()["paused"])


class WorkerShowTests(unittest.TestCase):
    def test_worker_plays_in_the_background_and_blocks_other_operations(self):
        events, changed = queue.Queue(), threading.Event()
        badge = FakeBadge()

        @contextmanager
        def awake(*args):
            yield True

        with (
            patch("show.live", badge.connect),
            patch.object(Show.__init__, "__defaults__", (badge.connect, __import__("time").time)),
            patch("worker.inhibit_sleep", awake),
            patch("bluez.scan_ble", return_value=[{"id": "ble:/x"}]),
        ):
            worker = DeviceWorker(events.put, show_changed=changed.set)
            worker.start()
            try:
                self.assertEqual(worker.show_request({"op": "showStatus"}), {"state": "idle"})
                worker.submit({"id": "1", "op": "scan", "kind": "ble"})
                self.assertIn("result", events.get(timeout=2))
                worker.submit({"id": "2", "op": "showStart", "deviceId": "ble:/x", "title": "T"})
                self.assertEqual(events.get(timeout=2), {"id": "2", "result": True})
                now = int(__import__("time").time() * 1000)
                worker.show_request({"op": "showQueue", **chunk(now, [1, 2, 3], 60, last=True)})
                worker.submit({"id": "3", "op": "scan", "kind": "ble"})
                self.assertIn("Stop the live display", events.get(timeout=2)["error"])
                self.assertTrue(changed.wait(2))
                self.assertFalse(worker.showing)
                self.assertEqual(badge.frames[-1], 3)
                self.assertEqual(badge.closed, 1)
                worker.submit({"id": "4", "op": "showStart", "deviceId": "ble:/x"})
                events.get(timeout=2)
                worker.show_request({"op": "showStop"})
                changed.clear()
                self.assertTrue(changed.wait(2) or not worker.showing)
            finally:
                worker.stop()
                worker.join(timeout=2)
            self.assertFalse(worker.is_alive())
            self.assertEqual(badge.opened, badge.closed)

    def test_inhibitor_accepts_other_reasons(self):
        with firmware.inhibit_sleep("sleep", "Test") as held:
            self.assertIn(held, (True, False))


if __name__ == "__main__":
    unittest.main()
