package app.dotwave;

import java.io.IOException;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

/** GATT callbacks and badge notifications arrive independently, in either order. */
final class GattEvents {
    enum Event { CONNECT, SERVICES, MTU, SUBSCRIBE, WRITE, DISCONNECT }
    private record Response(Event event, int status, int mtu) {}
    private final LinkedBlockingQueue<Response> responses = new LinkedBlockingQueue<>();
    private final LinkedBlockingQueue<Integer> acknowledgements = new LinkedBlockingQueue<>(1);
    private volatile boolean disconnected;

    void disconnected(int status) {
        disconnected = true;
        response(Event.DISCONNECT, status, 0);
        acknowledgements.offer(-1);
    }

    boolean isDisconnected() {
        return disconnected;
    }

    void response(Event event, int status, int mtu) {
        responses.offer(new Response(event, status, mtu));
    }

    void notification(byte[] value) {
        if (value != null && value.length == 1) acknowledgements.offer(value[0] & 0xff);
    }

    int await(Event event, boolean initiated, int seconds) throws IOException, InterruptedException {
        if (!initiated) throw new IOException("Bluetooth could not start " + event + ".");
        Response response = responses.poll(seconds, TimeUnit.SECONDS);
        if (disconnected) throw new IOException("Bluetooth badge disconnected. Scan again.");
        if (response == null) throw new IOException("Bluetooth " + event + " timed out.");
        if (response.event != event || response.status != 0) {
            throw new IOException("Bluetooth " + event + " failed (" + response.status + ").");
        }
        return response.mtu;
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
