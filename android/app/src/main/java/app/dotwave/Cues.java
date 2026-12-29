package app.dotwave;

import java.io.IOException;
import java.util.ArrayDeque;
import java.util.Arrays;

/** A time-ordered queue of live frames. Times are milliseconds since the epoch. */
final class Cues {
    static final int FRAME = 88, MAX_FRAMES = 20_000, MAX_CUES = 80_000, MAX_QUEUED = 600_000;
    static final long MAX_SPAN = 12 * 3_600_000L;
    private record Cue(long at, byte[] frame) {}

    private final ArrayDeque<Cue> waiting = new ArrayDeque<>();
    private byte[] current;
    private long until;
    private boolean last;

    void add(long from, long to, byte[] raw, int[] times, int[] order, boolean replace, boolean last)
            throws IOException {
        if (from < 0 || to <= from || to - from > MAX_SPAN || raw.length == 0 || raw.length % FRAME != 0
                || raw.length > MAX_FRAMES * FRAME || times.length == 0 || times.length > MAX_CUES
                || times.length != order.length || from + times[times.length - 1] >= to) {
            throw new IOException("Invalid live schedule.");
        }
        for (int i = 1; i < raw.length; i += 2) {
            if (raw[i] < 0 || raw[i] > 7) throw new IOException("Invalid live schedule.");
        }
        byte[][] pictures = new byte[raw.length / FRAME][];
        for (int i = 0; i < pictures.length; i++) {
            // Ready to send: the frame command followed by 44 little-endian columns.
            pictures[i] = new byte[FRAME + 1];
            pictures[i][0] = 3;
            System.arraycopy(raw, i * FRAME, pictures[i], 1, FRAME);
        }
        int previous = -1;
        for (int i = 0; i < times.length; i++) {
            if (times[i] <= previous || order[i] < 0 || order[i] >= pictures.length) {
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
        for (int i = 0; i < times.length; i++) waiting.add(new Cue(from + times[i], pictures[order[i]]));
        until = to;
        this.last = last;
    }

    /** Skip everything that is already over. */
    byte[] due(long now) {
        while (!waiting.isEmpty() && waiting.peek().at <= now) current = waiting.remove().frame;
        return current;
    }

    /** Milliseconds until the picture changes, at most one second. */
    long pause(long now) {
        return waiting.isEmpty() ? 1000 : Math.max(0, Math.min(1000, waiting.peek().at - now));
    }

    long until() { return until; }

    boolean finished(long now) { return last && now >= until; }

    static boolean same(byte[] a, byte[] b) { return a == b || Arrays.equals(a, b); }
}
