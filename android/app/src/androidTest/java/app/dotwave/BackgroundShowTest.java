package app.dotwave;

import android.app.Instrumentation;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.service.notification.StatusBarNotification;
import android.view.ViewGroup;
import android.webkit.WebView;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONObject;
import org.junit.After;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import java.util.stream.Collectors;

import static org.junit.Assert.*;

/** Run a show to a simulated badge while the app is hidden, closed and the phone is dozing. */
@RunWith(AndroidJUnit4.class)
public class BackgroundShowTest {
    private final Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
    private final Context context = instrumentation.getTargetContext();
    private final List<Integer> shown = new CopyOnWriteArrayList<>();
    private volatile boolean reachable = true;
    private volatile int closed;

    private String shell(String command) throws IOException {
        ParcelFileDescriptor out = instrumentation.getUiAutomation().executeShellCommand(command);
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                new ParcelFileDescriptor.AutoCloseInputStream(out)))) {
            return reader.lines().collect(Collectors.joining("\n"));
        }
    }

    /** Look only at locks held now. The same report also lists earlier ones. */
    private boolean holdsProcessor() {
        try {
            return shell("dumpsys power").split("Wake Locks: size=")[1].split("Suspend Blockers")[0]
                    .contains("Dotwave:show");
        } catch (IOException failed) {
            throw new AssertionError(failed);
        }
    }

    private void until(String what, BooleanSupplier check) {
        long end = SystemClock.elapsedRealtime() + 20_000;
        while (!check.getAsBoolean()) {
            if (SystemClock.elapsedRealtime() > end) fail(what);
            SystemClock.sleep(50);
        }
    }

    private ShowPlayer begin(ActivityScenario<MainActivity> app) throws Exception {
        ShowPlayer show = new ShowPlayer("New Year show", "party", false, () -> {
            if (!reachable) throw new IOException("Badge out of range");
            return new ShowPlayer.Link() {
                @Override public void frame(byte[] packet) throws IOException {
                    if (!reachable) throw new IOException("Link lost");
                    shown.add(BadgeProgram.liveCommand(packet)[1] & 0xff);
                }
                @Override public void close() { closed++; }
            };
        }, System::currentTimeMillis);
        show.open();
        int count = 240;
        byte[] raw = new byte[count * Cues.FRAME];
        int[] times = new int[count], order = new int[count];
        for (int i = 0; i < count; i++) {
            raw[i * Cues.FRAME] = (byte) i;
            times[i] = i * 250;
            order[i] = i;
        }
        long now = System.currentTimeMillis();
        show.queue(now, now + 120_000, raw, times, order, false, false, false);
        app.onActivity(activity -> ShowService.begin(activity, show, () -> {}));
        until("show starts", () -> shown.size() > 2);
        return show;
    }

    private Notification notification() {
        for (StatusBarNotification item : context.getSystemService(NotificationManager.class).getActiveNotifications()) {
            if ("show".equals(item.getNotification().getChannelId())) return item.getNotification();
        }
        return null;
    }

    /** The app asks for Bluetooth before it connects. Android requires it for this kind of service. */
    private void grantPermissions() throws IOException {
        if (Build.VERSION.SDK_INT >= 31) {
            shell("pm grant " + context.getPackageName() + " android.permission.BLUETOOTH_CONNECT");
            shell("pm grant " + context.getPackageName() + " android.permission.BLUETOOTH_SCAN");
        }
        if (Build.VERSION.SDK_INT >= 33) {
            shell("pm grant " + context.getPackageName() + " android.permission.POST_NOTIFICATIONS");
        }
    }

    @After public void wake() throws Exception {
        ShowPlayer show = ShowService.current();
        if (show != null) show.stop();
        shell("dumpsys deviceidle unforce");
        shell("dumpsys battery reset");
        shell("input keyevent KEYCODE_WAKEUP");
        shell("wm dismiss-keyguard");
    }

    @Test public void continuesWithoutTheAppAndWhileThePhoneDozes() throws Exception {
        grantPermissions();
        ShowPlayer show;
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            show = begin(app);
            shell("input keyevent KEYCODE_HOME");
            int before = shown.size();
            until("plays behind another app", () -> shown.size() >= before + 8);
        }
        // The activity is destroyed here. Only the service keeps the process going.
        shell("input keyevent KEYCODE_SLEEP");
        shell("dumpsys battery unplug");
        shell("dumpsys deviceidle force-idle");
        int asleep = shown.size();
        long start = SystemClock.elapsedRealtime();
        SystemClock.sleep(8000);
        int frames = shown.size() - asleep;
        double expected = (SystemClock.elapsedRealtime() - start) / 250.0;
        assertTrue(frames + " of " + expected + " frames while dozing", frames > expected * .9);
        assertEquals(ShowPlayer.State.PLAYING, show.state());
        assertTrue(holdsProcessor());

        reachable = false;
        until("notices the lost badge", () -> show.state() == ShowPlayer.State.RECONNECTING);
        String reconnecting = context.getString(R.string.show_reconnecting);
        until("tells the person", () -> notification() != null
                && reconnecting.contentEquals(notification().extras.getCharSequence(Notification.EXTRA_TEXT)));
        int last = shown.get(shown.size() - 1);
        reachable = true;
        until("rejoins", () -> show.state() == ShowPlayer.State.PLAYING && shown.get(shown.size() - 1) > last + 1);

        assertEquals("New Year show", notification().extras.getString(Notification.EXTRA_TITLE));
        notification().actions[0].actionIntent.send();
        until("stops from its notification", () -> show.state() == ShowPlayer.State.ENDED);
        until("removes the notification", () -> notification() == null);
        assertNull(ShowService.current());
        until("releases the processor", () -> !holdsProcessor());
        assertEquals(2, closed);
    }

    @Test public void aNewEditorFindsAndStopsTheRunningShow() throws Exception {
        grantPermissions();
        ShowPlayer show;
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            show = begin(app);
        }
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            await(app, "document.querySelector('.on-air')?.textContent.includes('New Year show')");
            evaluate(app, "document.querySelector('.on-air').click()");
            await(app, "[...document.querySelectorAll('dialog[open] button')].some(b => b.textContent.trim() === 'Stop broadcast')");
            evaluate(app, "[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent.trim() === 'Stop broadcast').click()");
            until("stops from the editor", () -> show.state() == ShowPlayer.State.ENDED);
            await(app, "!document.querySelector('.on-air')");
        }
    }

    /** Column n of the text holds the number n, so each picture names its place. */
    @Test public void aTextWaitsInTheBackgroundAndKeepsItsPlace() throws Exception {
        grantPermissions();
        List<Integer> places = new CopyOnWriteArrayList<>();
        ShowPlayer text = new ShowPlayer("Long text", "text-a-1", true, () -> {
            if (!reachable) throw new IOException("Badge out of range");
            return new ShowPlayer.Link() {
                @Override public void frame(byte[] packet) throws IOException {
                    if (!reachable) throw new IOException("Link lost");
                    byte[] sent = BadgeProgram.liveCommand(packet);
                    int place = (sent[1] & 0xff) | (sent[2] << 8);
                    if (places.isEmpty() || places.get(places.size() - 1) != place) places.add(place);
                }
                @Override public void close() { closed++; }
            };
        }, System::currentTimeMillis);
        text.open();
        int count = 1800;
        byte[] strip = new byte[(count + 43) * 2];
        int[] times = new int[count], order = new int[count];
        for (int i = 0; i < count + 43; i++) {
            strip[i * 2] = (byte) i;
            strip[i * 2 + 1] = (byte) (i >> 8);
        }
        for (int i = 0; i < count; i++) {
            times[i] = i * 50;
            order[i] = i;
        }
        text.queue(0, count * 50L, strip, times, order, true, false, true);
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            app.onActivity(activity -> ShowService.begin(activity, text, () -> {}));
            until("text starts", () -> places.size() > 5);
            shell("input keyevent KEYCODE_HOME");
        }
        shell("input keyevent KEYCODE_SLEEP");
        int before = places.size();
        until("goes on with the screen off", () -> places.size() > before + 60);

        String pause = context.getString(R.string.show_pause), resume = context.getString(R.string.show_resume);
        assertEquals(pause, notification().actions[1].title.toString());
        notification().actions[1].actionIntent.send();
        until("offers to resume", () -> resume.contentEquals(notification().actions[1].title));
        SystemClock.sleep(300);
        int held = places.size();
        SystemClock.sleep(1500);
        assertEquals(held, places.size());
        notification().actions[1].actionIntent.send();
        until("resumes", () -> places.size() > held + 20);

        reachable = false;
        until("notices the lost badge", () -> text.state() == ShowPlayer.State.RECONNECTING);
        SystemClock.sleep(1500);
        reachable = true;
        int lost = places.size();
        until("continues", () -> places.size() > lost + 20);
        for (int i = 0; i < places.size(); i++) assertEquals(i, (int) places.get(i));

        notification().actions[0].actionIntent.send();
        until("stops from its notification", () -> text.state() == ShowPlayer.State.ENDED);
        until("removes the notification", () -> notification() == null);
        JSONObject last = ShowService.lastText(context);
        assertEquals("text-a-1", last.getString("tag"));
        assertEquals((places.size() - 1) * 50L, last.getLong("at"));
    }

    private String evaluate(ActivityScenario<MainActivity> app, String js) throws Exception {
        CompletableFuture<String> result = new CompletableFuture<>();
        app.onActivity(activity -> {
            ViewGroup content = activity.findViewById(android.R.id.content);
            ((WebView) ((ViewGroup) content.getChildAt(0)).getChildAt(0)).evaluateJavascript(js, result::complete);
        });
        return result.get(10, TimeUnit.SECONDS);
    }

    private void await(ActivityScenario<MainActivity> app, String condition) throws Exception {
        long end = SystemClock.elapsedRealtime() + 30_000;
        while (!"true".equals(evaluate(app, "!!(" + condition + ")"))) {
            if (SystemClock.elapsedRealtime() > end) fail(condition);
            SystemClock.sleep(100);
        }
    }
}
