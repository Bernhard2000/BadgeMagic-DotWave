package app.dotwave;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.Locale;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.DoubleConsumer;

/** Serialize hardware operations off the UI and WebView threads, including cleanup. */
final class Bridge {
    // A replacement activity must not race a previous worker still finishing an installation.
    private static final AtomicReference<Object> DEVICE = new AtomicReference<>();
    private final MainActivity activity;
    private final UsbFirmware firmware;
    private final UsbBadges usb;
    private final BleBadges ble;
    private final ScheduledThreadPoolExecutor worker = new ScheduledThreadPoolExecutor(1);

    // Guarded by this. Keep cancellation joined to the original request, even before it starts.
    private String operation;
    private String writeId;
    private String cancelId;
    private Thread running;
    private boolean closed;

    // Worker only.
    private BadgeGatt live;
    private ScheduledFuture<?> idle;

    Bridge(MainActivity activity) {
        this.activity = activity;
        usb = new UsbBadges(activity);
        firmware = new UsbFirmware(activity, usb);
        ble = new BleBadges(activity);
        worker.setRemoveOnCancelPolicy(true);
        worker.setExecuteExistingDelayedTasksAfterShutdownPolicy(false);
    }

    private static String text(JSONObject request, String key) throws JSONException {
        if (request.opt(key) instanceof String value) return value;
        throw new JSONException("Expected " + key);
    }

    private void send(String id, String field, Object result) {
        send(id, field, result, null);
    }

    private void send(String id, String field, Object result, String stage) {
        try {
            String json = new JSONObject().put("id", id).put(field, result).put("stage", stage).toString()
                    .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
            activity.reply(json);
        } catch (JSONException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    void receive(String source) {
        String id = "";
        try {
            JSONObject request = new JSONObject(source);
            id = text(request, "id");
            if (id.isEmpty() || id.length() > 96) throw new JSONException("Invalid ID");
            dispatch(id, text(request, "op"), request);
        } catch (JSONException | NullPointerException malformed) {
            send(id, "error", "Invalid request.");
        }
    }

    private synchronized void dispatch(String id, String op, JSONObject request) throws JSONException {
        if (closed) return;
        switch (op) {
            case "info" -> send(id, "result", new JSONObject().put("platform", "android")
                    .put("version", BuildConfig.VERSION_NAME));
            case "awake" -> {
                activity.awake(request.getBoolean("enabled"));
                send(id, "result", true);
            }
            case "cancel" -> {
                if (!text(request, "requestId").equals(writeId) || cancelId != null) {
                    send(id, "result", false);
                    return;
                }
                cancelId = id;
                if (running != null) running.interrupt();
            }
            case "liveStop" -> worker.execute(() -> {
                try {
                    if (live != null) live.stop();
                    releaseLive();
                    send(id, "result", true);
                } catch (Exception e) {
                    releaseLive();
                    send(id, "error", "Could not confirm exit from live mode. Reconnect your badge.");
                }
            });
            case "showStatus" -> send(id, "result", status());
            case "showQueue" -> {
                ShowPlayer show = ShowService.current();
                try {
                    if (show == null) throw new IOException("Start a live display first.");
                    show.queue(request.getLong("from"), request.getLong("to"),
                            BadgeProgram.decode(text(request, "frames"), Cues.MAX_FRAMES * Cues.FRAME),
                            numbers(request.getJSONArray("times")), numbers(request.getJSONArray("order")),
                            request.optBoolean("scroll"), request.optBoolean("replace"), request.optBoolean("last"));
                    send(id, "result", true);
                } catch (IOException | IllegalArgumentException invalid) {
                    send(id, "error", invalid.getMessage());
                }
            }
            case "showPause" -> {
                ShowPlayer show = ShowService.current();
                if (show != null) show.pause(request.getBoolean("paused"));
                send(id, "result", true);
            }
            case "showStop" -> {
                ShowPlayer show = ShowService.current();
                if (show != null) show.stop();
                send(id, "result", true);
            }
            case "battery" -> send(id, "result", activity.battery(request.optBoolean("ask")));
            case "scan", "write", "liveStart", "liveFrame", "showStart", "save",
                    "firmwareStatus", "firmwareProbe", "firmwareFlash", "firmwareBle" -> {
                if (operation != null) {
                    send(id, "error", "Finish the current operation first.");
                    return;
                }
                operation = op;
                if (op.equals("write")) writeId = id;
                worker.execute(() -> execute(id, op, request));
            }
            default -> send(id, "error", "Unknown operation.");
        }
    }

    private void execute(String id, String op, JSONObject request) {
        Object result = null;
        String error = null;
        try {
            synchronized (this) {
                if (closed || cancelId != null) throw new InterruptedException();
                running = Thread.currentThread();
            }
            // Exports and file dialogs may accompany a show. Radio and USB work may not.
            if (!op.equals("save") && !DEVICE.compareAndSet(null, this) && DEVICE.get() != this) {
                throw new IOException(ShowService.current() != null ? "Stop the live display first."
                        : "Another device operation is in progress.");
            }
            result = perform(id, op, request);
        } catch (Exception ex) {
            if (op.equals("liveFrame") || op.equals("liveStart")) releaseLive();
            Throwable cause = ex instanceof ExecutionException ? ex.getCause() : ex;
            if (cause instanceof IOException || cause instanceof IllegalArgumentException) {
                error = cause.getMessage();
            } else if (cause instanceof SecurityException) {
                error = "Access denied. Check Android permissions and try again.";
            }
            if (error == null) error = "Could not complete the request. Please try again.";
        } finally {
            // Reserve the device across frames, until the live connection has closed.
            if (live == null) DEVICE.compareAndSet(this, null);
            synchronized (this) {
                if (cancelId != null) {
                    error = "Transfer cancelled. Send the full program again to finish updating the badge.";
                }
                operation = null;
                running = null;
                writeId = null;
                Thread.interrupted();
                if (!closed) {
                    if (error == null) send(id, "result", result);
                    else send(id, "error", error);
                    if (cancelId != null) send(cancelId, "result", true);
                }
                cancelId = null;
            }
        }
    }

    private static int[] numbers(JSONArray list) throws JSONException {
        if (list.length() > Cues.MAX_CUES) throw new JSONException("Too many cues");
        int[] values = new int[list.length()];
        for (int i = 0; i < values.length; i++) values[i] = list.getInt(i);
        return values;
    }

    private JSONObject status() throws JSONException {
        ShowPlayer show = ShowService.latest();
        if (show == null) return ShowService.lastText(activity);
        return new JSONObject().put("state", show.state().name().toLowerCase(Locale.ROOT))
                .put("title", show.title).put("tag", show.tag)
                .put("until", show.until()).put("at", show.at()).put("paused", show.paused())
                .put("error", show.error());
    }

    private boolean startShow(JSONObject request, String deviceId, byte[] pin) throws Exception {
        String title = request.optString("title", "Live display");
        ShowPlayer show = new ShowPlayer(title.substring(0, Math.min(80, title.length())),
                request.optString("tag"), request.optBoolean("paced"), () -> {
            BadgeGatt session = ble.connect(deviceId, pin);
            try {
                session.start();
            } catch (Exception failed) {
                session.close();
                throw failed;
            }
            return new ShowPlayer.Link() {
                @Override public void frame(byte[] packet) throws Exception { session.packet(packet); }
                @Override public void close() { session.close(); }
            };
        }, System::currentTimeMillis);
        show.open();
        DEVICE.set(show);
        activity.askForNotifications();
        ShowService.begin(activity, show, () -> DEVICE.compareAndSet(show, null));
        return true;
    }

    private Object perform(String id, String op, JSONObject request) throws Exception {
        if (op.equals("liveFrame")) {
            if (live == null) throw new IOException("Live session ended. Connect again.");
            live.frame(text(request, "data"));
            resetIdleTimeout();
            return true;
        }
        if (live != null) throw new IOException("Stop the live display first.");
        if (op.equals("firmwareStatus")) {
            return firmware.status(Boolean.TRUE.equals(request.opt("requestAccess")));
        }
        if (op.equals("firmwareBle")) {
            if (request.has("pin")) throw new IOException("A firmware version check cannot use a PIN.");
            String idOnScan = text(request, "deviceId");
            ble.selected(idOnScan); // Reject stale IDs before asking the system for permission.
            activity.requireBluetooth();
            try (BadgeGatt session = ble.connect(idOnScan, null)) {
                return new JSONObject().put("version", session.readFirmware());
            }
        }
        if (op.equals("firmwareProbe") || op.equals("firmwareFlash")) {
            FirmwareImage image = op.equals("firmwareProbe") ? null
                    : FirmwarePolicy.select(text(request, "variant"), text(request, "sha256"), text(request, "confirm"));
            return firmware.run(text(request, "deviceId"), image,
                    (stage, fraction) -> send(id, "progress", fraction, stage));
        }
        if (op.equals("save")) {
            String name = text(request, "name").replaceAll("[/\\\\\\p{Cntrl}]", "_").trim();
            String mime = text(request, "mime").split(";", 2)[0];
            if (name.isEmpty() || name.length() > 255 || !mime.matches("[\\w.+-]+/[\\w.+-]+")) {
                throw new IOException("Invalid filename or file type.");
            }
            return activity.save(name, mime, BadgeProgram.decode(text(request, "data"), BadgeProgram.MAX_EXPORT));
        }
        boolean wireless = op.equals("liveStart") || op.equals("showStart") || switch (text(request, "kind")) {
            case "ble" -> true;
            case "usb" -> false;
            default -> throw new IOException("Choose USB or Bluetooth.");
        };
        if (op.equals("scan")) {
            if (!wireless) return usb.scan();
            activity.requireBluetooth();
            return ble.scan();
        }
        String deviceId = text(request, "deviceId");
        byte[] pin = request.has("pin") ? BadgeProgram.pin(text(request, "pin")) : null;
        if (pin != null && !wireless) throw new IOException("PIN entry requires a Bluetooth badge.");
        if (op.equals("showStart")) {
            activity.requireBluetooth();
            return startShow(request, deviceId, pin);
        }
        if (op.equals("liveStart")) {
            activity.requireBluetooth();
            live = ble.connect(deviceId, pin);
            live.start();
            resetIdleTimeout();
            return true;
        }
        byte[] data = BadgeProgram.prepare(text(request, "data"), wireless);
        if (wireless) activity.requireBluetooth();
        DoubleConsumer progress = value -> send(id, "progress", value);
        int bytes = wireless ? ble.write(deviceId, pin, data, progress) : usb.write(deviceId, data, progress);
        return new JSONObject().put("bytes", bytes);
    }

    private void resetIdleTimeout() {
        if (idle != null) idle.cancel(false);
        idle = worker.schedule(this::releaseLive, 15, TimeUnit.SECONDS);
    }

    private void releaseLive() {
        if (idle != null) idle.cancel(false);
        BadgeGatt previous = live;
        live = null;
        if (previous != null) {
            activity.awake(false);
            try {
                previous.close();
            } finally {
                DEVICE.compareAndSet(this, null);
            }
        }
    }

    synchronized void stopLive() {
        if (!closed) worker.execute(this::releaseLive);
    }

    synchronized void close() {
        closed = true;
        if (running != null && !activity.isInstalling() && !"liveFrame".equals(operation)) running.interrupt();
        worker.execute(this::releaseLive);
        worker.shutdown();
    }
}
