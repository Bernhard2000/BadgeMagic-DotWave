package app.dotwave;

import java.io.IOException;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;

/** GATT callbacks and badge notifications arrive independently, in either order. */
final class GattEvents {
    enum Event { CONNECT, SERVICES, SUBSCRIBE, WRITE, DISCONNECT, REVISION }
    private record Response(Event event, int status, String version) {}
    private final LinkedBlockingQueue<Response> responses = new LinkedBlockingQueue<>();
    private final LinkedBlockingQueue<Integer> acknowledgements = new LinkedBlockingQueue<>(1);
    // onMtuChanged can be unsolicited, including before service discovery finishes.
    private final LinkedBlockingQueue<Integer> mtuChanges = new LinkedBlockingQueue<>(1);
    private volatile int mtu = 23;
    private volatile boolean disconnected;

    void disconnected(int status) {
        disconnected = true;
        response(Event.DISCONNECT, status);
        mtuChanges.offer(-1);
        acknowledgements.offer(-1);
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

    void requireLiveMtu(BooleanSupplier request) throws IOException, InterruptedException {
        mtuChanges.clear();
        if (disconnected) throw new IOException("Bluetooth badge disconnected.");
        // Three ATT header bytes plus the 89-byte frame. Reuse an existing negotiation.
        if (mtu >= 92) return;
        if (!request.getAsBoolean()) throw new IOException("Bluetooth MTU request failed.");
        Integer status = mtuChanges.poll(5, TimeUnit.SECONDS);
        if (disconnected) throw new IOException("Bluetooth badge disconnected.");
        if (status == null) throw new IOException("Bluetooth MTU request timed out.");
        if (status != 0 || mtu < 92) {
            throw new IOException("Bluetooth MTU too small for 89-byte live frames.");
        }
    }

    void notification(byte[] value) {
        if (value != null && value.length == 1) acknowledgements.offer(value[0] & 0xff);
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
        if (response.event != event || response.status != 0) {
            throw new IOException("Bluetooth " + label + " failed (" + response.status + ").");
        }
        return response;
    }

    void command(byte[] data, BadgeProgram.Send send) throws IOException, InterruptedException {
        acknowledgements.clear();
        send.packet(data);
        Integer ack = acknowledgements.poll(2, TimeUnit.SECONDS);
        if (disconnected) throw new IOException("Bluetooth badge disconnected.");
        if (ack == null) throw new IOException("Badge did not acknowledge the live command.");
        if (ack != 0) throw new IOException("Badge rejected the live command (" + ack + ").");
    }
}
