package app.dotwave;

import java.io.IOException;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.function.LongSupplier;

/**
 * Plays queued frames at their wall-clock times. It belongs to the process, not to an
 * activity, so a countdown continues while the editor is hidden or gone.
 */
final class ShowPlayer {
    interface Link extends AutoCloseable {
        void frame(byte[] packet) throws Exception;
        @Override void close();
    }
    interface Connector { Link connect() throws Exception; }
    enum State { CONNECTING, PLAYING, RECONNECTING, ENDED }

    static final long REFRESH = 5000, STARVED = 120_000;
    final String title, tag;
    private final Connector connector;
    private final LongSupplier clock;
    private final long started;

    // Guarded by this.
    private final Cues cues = new Cues();
    private State state = State.CONNECTING;
    private String error = "";

    // Only the thread that calls step().
    private Link link;
    private byte[] sent;
    private long sentAt, retryAt;
    private int failures;

    private volatile boolean stopping;
    private volatile Thread working;
    private Runnable changed = () -> {};
    private ScheduledThreadPoolExecutor worker;
    private ScheduledFuture<?> next;
    private int chain;

    ShowPlayer(String title, String tag, Connector connector, LongSupplier clock) {
        this.title = title;
        this.tag = tag;
        this.connector = connector;
        this.clock = clock;
        started = clock.getAsLong();
    }

    /** The first connection reports its error to the person who started the show. */
    void open() throws Exception {
        link = connector.connect();
        sent = null;
        failures = 0;
        set(State.PLAYING, "");
    }

    synchronized void run(Runnable changed) {
        this.changed = changed;
        worker = new ScheduledThreadPoolExecutor(1, task -> new Thread(task, "Badge show"));
        worker.setRemoveOnCancelPolicy(true);
        wake();
    }

    /** Start a new chain of steps. One that is still waiting or sending ends by itself. */
    private synchronized void wake() {
        if (worker == null || worker.isShutdown()) return;
        if (next != null) next.cancel(false);
        int turn = ++chain;
        next = worker.schedule(() -> advance(turn), 0, TimeUnit.MILLISECONDS);
    }

    private void advance(int turn) {
        State before = state();
        working = Thread.currentThread();
        long wait = step();
        working = null;
        Thread.interrupted();
        synchronized (this) {
            if (wait < 0) worker.shutdownNow();
            else if (turn == chain) next = worker.schedule(() -> advance(turn), wait, TimeUnit.MILLISECONDS);
        }
        if (before != state()) changed.run();
    }

    void queue(long from, long to, byte[] raw, int[] times, int[] order, boolean replace, boolean last)
            throws IOException {
        synchronized (this) {
            if (state == State.ENDED || stopping) {
                throw new IOException("Live display has ended. Start a new session.");
            }
            cues.add(from, to, raw, times, order, replace, last);
        }
        wake();
    }

    void stop() {
        stopping = true;
        Thread busy = working;
        if (busy != null && state() == State.RECONNECTING) busy.interrupt();
        wake();
    }

    synchronized State state() { return state; }
    synchronized String error() { return error; }
    synchronized long until() { return cues.until(); }

    private synchronized void set(State state, String error) {
        this.state = state;
        this.error = error;
    }

    private void close() {
        Link old = link;
        link = null;
        if (old != null) old.close();
    }

    private long end(String reason) {
        close();
        set(State.ENDED, reason);
        return -1;
    }

    private long lost(Exception reason, long now) {
        close();
        failures++;
        String text = reason.getMessage();
        set(State.RECONNECTING, text == null ? "Connection lost." : text);
        retryAt = now + Math.min(20_000, 1000L << Math.min(failures, 5));
        return stopping ? 0 : 1000;
    }

    /** Do the work that is due. Returns milliseconds to wait, or −1 once finished. */
    long step() {
        if (stopping) return end("");
        long now = clock.getAsLong();
        byte[] picture;
        boolean finished;
        long until;
        synchronized (this) {
            picture = cues.due(now);
            finished = cues.finished(now);
            until = cues.until();
        }
        if (finished) return end("");
        if (now >= (until == 0 ? started : until) + STARVED) {
            return end("The editor stopped supplying frames.");
        }
        if (link == null) {
            // The phone's clock may be corrected backwards while waiting.
            if (retryAt > now && retryAt - now <= 20_000) return Math.min(1000, retryAt - now);
            try {
                open();
            } catch (Exception unavailable) {
                return lost(unavailable, clock.getAsLong());
            }
            return 0;
        }
        if (picture != null && (!Cues.same(picture, sent) || now - sentAt >= REFRESH || now < sentAt)) {
            try {
                link.frame(picture);
            } catch (Exception broken) {
                return lost(broken, clock.getAsLong());
            }
            sent = picture;
            sentAt = now;
        }
        synchronized (this) {
            return cues.pause(clock.getAsLong());
        }
    }
}
