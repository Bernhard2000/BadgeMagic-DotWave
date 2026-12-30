package app.dotwave;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import org.json.JSONException;
import org.json.JSONObject;

/** Keeps the process and processor awake while a show plays on the badge. */
public final class ShowService extends Service {
    private static final String CHANNEL = "show", STOP = "app.dotwave.STOP_SHOW",
            PAUSE = "app.dotwave.PAUSE_SHOW", RESUME = "app.dotwave.RESUME_SHOW";
    private static final String TEXT = "text";
    private static final int ID = 7;
    private static final long LONGEST = 24 * 3_600_000L;
    // The show belongs to the process. A new activity finds it here.
    private static volatile ShowPlayer player;
    private PowerManager.WakeLock wake;

    static ShowPlayer current() {
        ShowPlayer show = player;
        return show == null || show.state() == ShowPlayer.State.ENDED ? null : show;
    }

    static ShowPlayer latest() { return player; }

    static void begin(Context context, ShowPlayer show, Runnable ended) {
        Context app = context.getApplicationContext();
        Handler main = new Handler(Looper.getMainLooper());
        player = show;
        app.startForegroundService(new Intent(app, ShowService.class));
        show.run(() -> {
            boolean over = show.state() == ShowPlayer.State.ENDED;
            if (over) {
                if (show.paced) remember(app, show);
                ended.run();
            }
            main.post(() -> {
                if (player != show) return;
                if (over) app.stopService(new Intent(app, ShowService.class));
                else app.getSystemService(NotificationManager.class).notify(ID, notification(app, show));
            });
        });
    }

    /** The editor may be closed while a text plays. Tell it next time where the text stopped. */
    private static void remember(Context app, ShowPlayer show) {
        app.getSharedPreferences(TEXT, MODE_PRIVATE).edit()
                .putString("tag", show.tag).putLong("at", show.at()).putString("error", show.error()).apply();
    }

    static JSONObject lastText(Context context) throws JSONException {
        SharedPreferences last = context.getSharedPreferences(TEXT, MODE_PRIVATE);
        String tag = last.getString("tag", null);
        if (tag == null) return new JSONObject().put("state", "idle");
        return new JSONObject().put("state", "ended").put("tag", tag)
                .put("at", last.getLong("at", 0)).put("error", last.getString("error", ""));
    }

    private static Notification.Action action(Context context, int code, String action, int label) {
        PendingIntent run = PendingIntent.getService(context, code,
                new Intent(context, ShowService.class).setAction(action),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Action.Builder(null, context.getString(label), run).build();
    }

    private static Notification notification(Context context, ShowPlayer show) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(
                CHANNEL, context.getString(R.string.show_channel), NotificationManager.IMPORTANCE_LOW));
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent open = PendingIntent.getActivity(context, 0, new Intent(context, MainActivity.class)
                .setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP), flags);
        boolean lost = show != null && show.state() == ShowPlayer.State.RECONNECTING;
        boolean paused = show != null && show.paused();
        Notification.Builder note = new Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.alien)
                .setContentTitle(show == null ? context.getString(R.string.show_channel) : show.title)
                .setContentText(context.getString(lost ? R.string.show_reconnecting
                        : paused ? R.string.show_paused : R.string.show_running))
                .setOngoing(true).setShowWhen(false).setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_SERVICE)
                .setContentIntent(open)
                .addAction(action(context, 1, STOP, R.string.show_stop));
        if (show != null && show.paced) {
            note.addAction(paused ? action(context, 2, RESUME, R.string.show_resume)
                    : action(context, 3, PAUSE, R.string.show_pause));
        }
        return note.build();
    }

    @SuppressLint("WakelockTimeout")
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        Notification note = notification(this, player);
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(ID, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
        } else {
            startForeground(ID, note);
        }
        ShowPlayer show = current();
        if (show == null) {
            stopSelf();
        } else if (intent != null && STOP.equals(intent.getAction())) {
            show.stop();
        } else if (intent != null && (PAUSE.equals(intent.getAction()) || RESUME.equals(intent.getAction()))) {
            show.pause(PAUSE.equals(intent.getAction()));
        } else if (wake == null) {
            wake = getSystemService(PowerManager.class)
                    .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Dotwave:show");
            wake.acquire(LONGEST);
        }
        return START_NOT_STICKY;
    }

    @Override public void onDestroy() {
        if (wake != null && wake.isHeld()) wake.release();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
