package app.dotwave;

import java.io.IOException;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;

/** GATT callbacks and badge notifications arrive independently, in either order. */
final class GattEvents {
    enum Event { CONNECT, SERVICES, SUBSCRIBE, WRITE, DISCONNECT }
    private record Response(Event event, int status) {}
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
        responses.offer(new Response(event, status));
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
        if (!initiated) throw new IOException("Bluetooth could not start " + event + ".");
        Response response = responses.poll(seconds, TimeUnit.SECONDS);
        if (disconnected) throw new IOException("Bluetooth badge disconnected. Scan again.");
        if (response == null) throw new IOException("Bluetooth " + event + " timed out.");
        if (response.event != event || response.status != 0) {
            throw new IOException("Bluetooth " + event + " failed (" + response.status + ").");
        }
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
