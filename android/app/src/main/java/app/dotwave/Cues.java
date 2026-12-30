package app.dotwave;

import java.io.IOException;
import java.util.ArrayDeque;
import java.util.Arrays;

/** A time-ordered queue of live frames. Times are milliseconds since the epoch, or since the start of a text. */
final class Cues {
    static final int FRAME = 88, MAX_FRAMES = 20_000, MAX_CUES = 80_000, MAX_QUEUED = 600_000;
    static final long MAX_SPAN = 12 * 3_600_000L;
    private record Cue(long at, byte[] strip, int first) {
        /** Ready to send: the frame command followed by 44 little-endian columns. */
        byte[] frame() {
            byte[] packet = new byte[FRAME + 1];
            packet[0] = 3;
            System.arraycopy(strip, first, packet, 1, FRAME);
            return packet;
        }
    }

    private final ArrayDeque<Cue> waiting = new ArrayDeque<>();
    private byte[] current;
    private long at = -1, until;
    private boolean last;

    /** A scrolling text is one strip. Each cue names its first column instead of a frame. */
    void add(long from, long to, byte[] raw, int[] times, int[] order, boolean scroll, boolean replace, boolean last)
            throws IOException {
        int unit = scroll ? 2 : FRAME;
        if (from < 0 || to <= from || to - from > MAX_SPAN || raw.length < FRAME || raw.length % unit != 0
                || raw.length > MAX_FRAMES * FRAME || times.length == 0 || times.length > MAX_CUES
                || times.length != order.length || from + times[times.length - 1] >= to) {
            throw new IOException("Invalid live schedule.");
        }
        for (int i = 1; i < raw.length; i += 2) {
            if (raw[i] < 0 || raw[i] > 7) throw new IOException("Invalid live schedule.");
        }
        int highest = (raw.length - FRAME) / unit;
        int previous = -1;
        for (int i = 0; i < times.length; i++) {
            if (times[i] <= previous || order[i] < 0 || order[i] > highest) {
                throw new IOException("Invalid live schedule.");
            }
            previous = times[i];
        }
        if (replace) {
            while (!waiting.isEmpty() && waiting.peekLast().at >= from) waiting.removeLast();
        } else if (!waiting.isEmpty() && waiting.peekLast().at >= from) {
            throw new IOException("Live frames must be queued in order.");
        }
        if (waiting.size() + times.length > MAX_QUEUED) {
            throw new IOException("Too many live frames are waiting.");
        }
        for (int i = 0; i < times.length; i++) waiting.add(new Cue(from + times[i], raw, order[i] * unit));
        until = to;
        this.last = last;
    }

    /** Skip everything that is already over. */
    byte[] due(long now) {
        Cue cue = null;
        while (!waiting.isEmpty() && waiting.peek().at <= now) cue = waiting.remove();
        if (cue != null) show(cue);
        return current;
    }

    private void show(Cue cue) {
        at = cue.at;
        current = cue.frame();
    }

    /** Show the next picture without skipping any. */
    void advance() { show(waiting.remove()); }

    byte[] current() { return current; }

    /** When the current picture was due, or −1. */
    long at() { return at; }

    /** When the next picture is due, or −1. */
    long following() { return waiting.isEmpty() ? -1 : waiting.peek().at; }

    /** Milliseconds until the picture changes, at most one second. */
    long pause(long now) {
        return waiting.isEmpty() ? 1000 : Math.max(0, Math.min(1000, waiting.peek().at - now));
    }

    long until() { return until; }

    boolean finished(long now) { return last && now >= until; }

    static boolean same(byte[] a, byte[] b) { return a == b || Arrays.equals(a, b); }
}
