package app.dotwave;

import java.io.IOException;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;

/** GATT callbacks arrive on their own thread. MTU changes can arrive at any time. */
final class GattEvents {
    enum Event { CONNECT, SERVICES, WRITE, DISCONNECT, REVISION }
    /** ATT "unlikely error". FOSSASIA firmware answers this before it has received a valid PIN. */
    private static final int REFUSED = 14;
    private record Response(Event event, int status, String version) {}
    private final LinkedBlockingQueue<Response> responses = new LinkedBlockingQueue<>();
    // onMtuChanged can be unsolicited, including before service discovery finishes.
    private final LinkedBlockingQueue<Integer> mtuChanges = new LinkedBlockingQueue<>(1);
    private volatile int mtu = 23;
    private volatile boolean disconnected;

    void disconnected(int status) {
        disconnected = true;
        response(Event.DISCONNECT, status);
        mtuChanges.offer(-1);
    }

    boolean isDisconnected() {
        return disconnected;
    }

    void response(Event event, int status) {
        responses.offer(new Response(event, status, null));
    }

    void revision(int status, byte[] value) {
        // Consume legacy callbacks' mutable characteristic values before returning to Android.
        responses.offer(new Response(Event.REVISION, status, status == 0 ? FirmwarePolicy.bleVersion(value) : null));
    }

    String awaitRevision(boolean initiated, int seconds) throws IOException, InterruptedException {
        Response reply = awaitResponse(Event.REVISION, initiated, seconds);
        if (reply.version == null) throw new IOException("This badge did not report a readable firmware version.");
        return reply.version;
    }

    void mtuChanged(int status, int size) {
        if (status == 0) mtu = size;
        mtuChanges.offer(status);
    }

    /**
     * Ask for room for a whole live frame: three ATT header bytes plus 89. FOSSASIA v0.2 grants
     * only 64. Android then sends the frame in parts (a GATT long write), so any answer will do.
     */
    void growMtu(BooleanSupplier request) throws IOException, InterruptedException {
        mtuChanges.clear();
        if (!disconnected && mtu < 92 && request.getAsBoolean()) mtuChanges.poll(5, TimeUnit.SECONDS);
        if (disconnected) throw new IOException("Bluetooth badge disconnected.");
    }

    void await(Event event, boolean initiated, int seconds) throws IOException, InterruptedException {
        awaitResponse(event, initiated, seconds);
    }

    private Response awaitResponse(Event event, boolean initiated, int seconds) throws IOException, InterruptedException {
        String label = event == Event.REVISION ? "firmware version check" : event.name();
        if (!initiated) throw new IOException("Bluetooth could not start " + label + ".");
        Response response = responses.poll(seconds, TimeUnit.SECONDS);
        if (disconnected) throw new IOException("Bluetooth badge disconnected. Scan again.");
        if (response == null) throw new IOException("Bluetooth " + label + " timed out.");
        if (response.event == event && event == Event.WRITE && response.status == REFUSED) {
            throw new IOException("The badge refused the data. If it shows a four-digit PIN, enter it and try again.");
        }
        if (response.event != event || response.status != 0) {
            throw new IOException("Bluetooth " + label + " failed (" + response.status + ").");
        }
        return response;
    }
}
