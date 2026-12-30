package app.dotwave;

import org.junit.Test;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

public class ShowPlayerTest {
    private long now = 100_000;
    private final List<Integer> shown = new ArrayList<>();
    private int absent, opened, closed;
    private boolean fail;

    private ShowPlayer.Link connect() throws IOException {
        if (absent > 0) {
            absent--;
            throw new IOException("Badge out of range");
        }
        opened++;
        return new ShowPlayer.Link() {
            @Override public void frame(byte[] packet) throws IOException {
                if (fail) {
                    fail = false;
                    throw new IOException("Link lost");
                }
                assertEquals(89, packet.length);
                assertEquals(3, packet[0]);
                shown.add((int) packet[1]);
            }
            @Override public void close() { closed++; }
        };
    }

    private static byte[] pictures(int count) {
        byte[] raw = new byte[count * Cues.FRAME];
        for (int i = 0; i < raw.length; i += 2) raw[i] = (byte) (i / Cues.FRAME);
        return raw;
    }

    private static int[] range(int count, int step) {
        int[] values = new int[count];
        for (int i = 0; i < count; i++) values[i] = i * step;
        return values;
    }

    private boolean play(ShowPlayer show, long end) {
        while (now < end) {
            long wait = show.step();
            if (wait < 0) return false;
            now += Math.max(wait, 10);
        }
        return true;
    }

    private ShowPlayer show() throws Exception {
        ShowPlayer show = new ShowPlayer("Party", "party", false, this::connect, () -> now);
        show.open();
        return show;
    }

    @Test public void sendsChangesRefreshesAndFinishes() throws Exception {
        ShowPlayer show = show();
        show.queue(100_000, 112_000, pictures(3), new int[]{0, 2000, 3000}, new int[]{0, 1, 2}, false, false, true);
        assertFalse(play(show, 200_000));
        assertEquals(List.of(0, 1, 2, 2), shown);
        assertEquals(ShowPlayer.State.ENDED, show.state());
        assertEquals("", show.error());
        assertEquals(opened, closed);
        assertThrows(IOException.class, () -> show.queue(0, 9, pictures(1), new int[]{0}, new int[]{0}, false, false, true));
    }

    @Test public void rejoinsAtTheCurrentSecondAfterLosingTheBadge() throws Exception {
        ShowPlayer show = show();
        show.queue(100_000, 160_000, pictures(60), range(60, 1000), range(60, 1), false, false, true);
        assertTrue(play(show, 103_500));
        fail = true;
        absent = 2;
        assertTrue(play(show, 105_000));
        assertEquals(ShowPlayer.State.RECONNECTING, show.state());
        assertTrue(play(show, 130_000));
        assertEquals(ShowPlayer.State.PLAYING, show.state());
        assertEquals(List.of(0, 1, 2, 3), shown.subList(0, 4));
        int resumed = shown.get(4);
        assertTrue(resumed > 6);
        for (int i = 4; i < shown.size(); i++) assertEquals(resumed + i - 4, (int) shown.get(i));
        assertEquals(29, (int) shown.get(shown.size() - 1));
    }

    @Test public void replacesTheFutureAndEndsWithoutAnEditor() throws Exception {
        ShowPlayer show = show();
        show.queue(100_000, 110_000, pictures(10), range(10, 1000), range(10, 1), false, false, false);
        assertTrue(play(show, 102_100));
        show.queue(102_100, 104_000, pictures(12), new int[]{0}, new int[]{11}, false, true, false);
        assertTrue(play(show, 220_000));
        assertEquals(List.of(0, 1, 2, 11), shown.subList(0, 4));
        assertFalse(play(show, 230_000));
        assertTrue(show.error().contains("editor"));
    }

    // A long text must show every column, whatever happens to the link.
    private final List<Integer> places = new ArrayList<>();
    private final List<Long> moments = new ArrayList<>();
    private long delay = 20;

    /** Column n holds the number n, so a picture names its place. */
    private static byte[] strip(int first, int count) {
        byte[] raw = new byte[(count + 43) * 2];
        for (int i = 0; i < count + 43; i++) {
            raw[i * 2] = (byte) (first + i);
            raw[i * 2 + 1] = (byte) ((first + i) >> 8);
        }
        return raw;
    }

    private ShowPlayer text(int count, boolean last) throws Exception {
        ShowPlayer show = new ShowPlayer("Long text", "text-a", true, () -> {
            ShowPlayer.Link link = connect();
            return new ShowPlayer.Link() {
                @Override public void frame(byte[] packet) throws Exception {
                    now += delay;
                    link.frame(packet);
                    int place = (packet[1] & 0xff) | (packet[2] << 8);
                    if (places.isEmpty() || places.get(places.size() - 1) != place) {
                        places.add(place);
                        moments.add(now);
                    }
                }
                @Override public void close() { link.close(); }
            };
        }, () -> now);
        show.open();
        show.queue(0, count * 50L, strip(0, count), range(count, 50), range(count, 1), true, false, last);
        return show;
    }

    private boolean run(ShowPlayer show, long duration) {
        long end = now + duration;
        while (now < end) {
            long wait = show.step();
            if (wait < 0) return false;
            now += Math.max(wait, 1);
        }
        return true;
    }

    private void assertEveryColumn(int count) {
        assertEquals(count, places.size());
        for (int i = 0; i < count; i++) assertEquals(i, (int) places.get(i));
    }

    @Test public void aTextKeepsAnEvenPaceAcrossChunks() throws Exception {
        ShowPlayer show = text(100, false);
        show.queue(5000, 10_000, strip(100, 100), range(100, 50), range(100, 1), true, false, true);
        assertFalse(run(show, 60_000));
        assertEveryColumn(200);
        assertEquals(199 * 50, moments.get(199) - moments.get(0), 50);
        assertEquals(9950, show.at());
        assertEquals("", show.error());
    }

    @Test public void aSlowRadioStretchesATextWithoutRushingAfterwards() throws Exception {
        ShowPlayer show = text(200, true);
        delay = 300;
        assertTrue(run(show, 6000));
        delay = 10;
        int slow = places.size() + 2;
        assertFalse(run(show, 60_000));
        assertEveryColumn(200);
        for (int i = slow + 1; i < 200; i++) assertTrue(moments.get(i) - moments.get(i - 1) >= 45);
    }

    @Test public void aTextWaitsForItsBadgeAndForAPause() throws Exception {
        ShowPlayer show = text(200, true);
        assertTrue(run(show, 2000));
        fail = true;
        absent = 3;
        assertTrue(run(show, 5000));
        assertEquals(ShowPlayer.State.RECONNECTING, show.state());
        assertTrue(run(show, 28_000));
        assertEquals(2, opened);
        show.pause(true);
        assertTrue(run(show, 100));
        int held = places.size(), sent = shown.size();
        assertTrue(held < 200);
        assertTrue(run(show, 60_000));
        assertEquals(held, places.size());
        assertTrue(shown.size() - sent > 9);
        assertTrue(show.paused());
        show.pause(false);
        assertFalse(run(show, 60_000));
        assertEveryColumn(200);
    }

    @Test public void clockChangesDoNotMoveAText() throws Exception {
        now = 10_000_000;
        ShowPlayer show = text(300, true);
        assertTrue(run(show, 2000));
        now -= 3_600_000;
        assertTrue(run(show, 2000));
        now += 7_200_000;
        assertFalse(run(show, 60_000));
        assertEveryColumn(300);
    }

    @Test public void aTextEndsWhenItsBadgeStaysAwayAndKeepsItsPlace() throws Exception {
        ShowPlayer show = text(200, false);
        assertTrue(run(show, 2000));
        fail = true;
        absent = 1_000_000;
        assertTrue(run(show, 1_700_000));
        assertFalse(run(show, 200_000));
        assertTrue(show.error().contains("did not come back"));
        assertTrue(show.at() > 1500);
        absent = 0;
        ShowPlayer party = show();
        party.pause(true);
        assertFalse(party.paused());
    }

    @Test public void rejectsMalformedSchedules() {
        Cues cues = new Cues();
        byte[] high = pictures(1);
        high[1] = 8;
        assertThrows(IOException.class, () -> cues.add(5, 5, pictures(1), new int[]{0}, new int[]{0}, false, false, false));
        assertThrows(IOException.class, () -> cues.add(0, 9, new byte[87], new int[]{0}, new int[]{0}, false, false, false));
        assertThrows(IOException.class, () -> cues.add(0, 9, high, new int[]{0}, new int[]{0}, false, false, false));
        assertThrows(IOException.class, () -> cues.add(0, 9, pictures(1), new int[]{0}, new int[]{1}, false, false, false));
        assertThrows(IOException.class, () -> cues.add(0, 9, pictures(1), new int[]{3, 3}, new int[]{0, 0}, false, false, false));
        assertThrows(IOException.class, () -> cues.add(0, 9, pictures(1), new int[]{9}, new int[]{0}, false, false, false));
        assertThrows(IOException.class, () -> cues.add(0, 9, strip(0, 2), new int[]{0}, new int[]{2}, true, false, false));
        assertThrows(IOException.class, () -> cues.add(0, 9, new byte[89], new int[]{0}, new int[]{0}, true, false, false));
        assertThrows(IOException.class,
                () -> cues.add(0, Cues.MAX_SPAN + 1, pictures(1), new int[]{0}, new int[]{0}, false, false, false));
        assertNull(cues.due(100));
    }

    @Test public void runsOnItsOwnThreadUntilStopped() throws Exception {
        ShowPlayer show = new ShowPlayer("Clock", "", false, this::connect, System::currentTimeMillis);
        show.open();
        CountDownLatch ended = new CountDownLatch(1);
        long start = System.currentTimeMillis();
        show.queue(start, start + 60_000, pictures(20), range(20, 20), range(20, 1), false, false, false);
        show.run(() -> { if (show.state() == ShowPlayer.State.ENDED) ended.countDown(); });
        Thread.sleep(700);
        show.stop();
        assertTrue(ended.await(2, TimeUnit.SECONDS));
        assertEquals(19, (int) shown.get(shown.size() - 1));
        assertEquals(1, closed);
    }
}
