package app.dotwave;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.BluetoothStatusCodes;
import android.content.Context;
import android.os.Build;

import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.function.DoubleConsumer;

import static android.bluetooth.BluetoothGattCharacteristic.PROPERTY_NOTIFY;
import static android.bluetooth.BluetoothGattCharacteristic.PROPERTY_WRITE;
import static android.bluetooth.BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT;

/** One connection, one operation at a time. Android may deliver a frame ACK before its write callback. */
@SuppressLint("MissingPermission") // MainActivity checks before scan and connection.
final class BadgeGatt extends BluetoothGattCallback implements AutoCloseable {
    private static UUID uuid(String id) { return UUID.fromString("0000" + id + "-0000-1000-8000-00805f9b34fb"); }
    private static final UUID PROGRAM = uuid("fee0"), DATA = uuid("fee1");
    static final UUID LIVE = uuid("f055");
    private static final UUID STATUS = uuid("f056"), CONTROL = uuid("f057"), CCC = uuid("2902");

    private enum Event { CONNECT, SERVICES, MTU, SUBSCRIBE, WRITE, DISCONNECT }
    private record Response(Event event, int status, int mtu) {}
    private final LinkedBlockingQueue<Response> responses = new LinkedBlockingQueue<>();
    private final LinkedBlockingQueue<Integer> acknowledgements = new LinkedBlockingQueue<>(1);
    private BluetoothGatt gatt;
    private BluetoothGattCharacteristic control;
    private BluetoothGattCharacteristic status;
    private volatile boolean disconnected;
    private boolean streaming;

    @Override public void onConnectionStateChange(BluetoothGatt g, int result, int state) {
        if (result != BluetoothGatt.GATT_SUCCESS || state == BluetoothProfile.STATE_DISCONNECTED) {
            disconnected = true;
            responses.offer(new Response(Event.DISCONNECT, result, 0));
            acknowledgements.offer(-1);
        } else if (state == BluetoothProfile.STATE_CONNECTED) {
            responses.offer(new Response(Event.CONNECT, result, 0));
        }
    }

    @Override public void onServicesDiscovered(BluetoothGatt g, int result) {
        responses.offer(new Response(Event.SERVICES, result, 0));
    }

    @Override public void onMtuChanged(BluetoothGatt g, int mtu, int result) {
        responses.offer(new Response(Event.MTU, result, mtu));
    }

    @Override public void onDescriptorWrite(BluetoothGatt g, BluetoothGattDescriptor desc, int result) {
        if (CCC.equals(desc.getUuid())) responses.offer(new Response(Event.SUBSCRIBE, result, 0));
    }

    @Override public void onCharacteristicWrite(BluetoothGatt g, BluetoothGattCharacteristic c, int result) {
        if (DATA.equals(c.getUuid()) || CONTROL.equals(c.getUuid())) {
            responses.offer(new Response(Event.WRITE, result, 0));
        }
    }

    @SuppressWarnings("deprecation")
    @Override public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c) {
        onCharacteristicChanged(g, c, c.getValue());
    }

    @Override public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c, byte[] value) {
        if (STATUS.equals(c.getUuid()) && value != null && value.length > 0) {
            acknowledgements.offer(value[0] & 0xff);
        }
    }

    private Response await(Event event, boolean initiated, int seconds) throws IOException, InterruptedException {
        if (!initiated) throw new IOException("Bluetooth could not start " + event + ".");
        Response response = responses.poll(seconds, TimeUnit.SECONDS);
        if (disconnected) throw new IOException("Bluetooth badge disconnected. Scan again.");
        if (response == null) throw new IOException("Bluetooth " + event + " timed out.");
        if (response.event != event || response.status != BluetoothGatt.GATT_SUCCESS) {
            throw new IOException("Bluetooth " + event + " failed (" + response.status + ").");
        }
        return response;
    }

    static BadgeGatt connect(Context context, BluetoothDevice device, byte[] pin)
            throws IOException, InterruptedException {
        BadgeGatt link = new BadgeGatt();
        try {
            link.gatt = device.connectGatt(context, false, link, BluetoothDevice.TRANSPORT_LE);
            link.await(Event.CONNECT, link.gatt != null, 12);
            link.await(Event.SERVICES, link.gatt.discoverServices(), 10);
            if (pin != null) {
                if (link.gatt.getService(LIVE) == null) {
                    throw new IOException("PIN entry requires the FOSSASIA F055 service.");
                }
                try {
                    link.write(link.require(PROGRAM, DATA, PROPERTY_WRITE), pin);
                } catch (IOException e) {
                    throw new IOException("PIN write failed. Check the code on the badge and reconnect.");
                }
                Thread.sleep(120);
            }
            return link;
        } catch (IOException | InterruptedException | RuntimeException e) {
            link.close();
            throw e;
        }
    }

    private BluetoothGattCharacteristic require(UUID service, UUID id, int property) throws IOException {
        BluetoothGattService s = gatt.getService(service);
        BluetoothGattCharacteristic c = s == null ? null : s.getCharacteristic(id);
        if (c == null || (c.getProperties() & property) == 0) {
            throw new IOException(service.equals(LIVE)
                    ? "This badge does not support FOSSASIA live mode (F055/F056/F057)."
                    : "This badge has no writable FEE0/FEE1 display service.");
        }
        return c;
    }

    @SuppressWarnings("deprecation")
    private void write(BluetoothGattCharacteristic c, byte[] data) throws IOException, InterruptedException {
        if (Thread.interrupted()) throw new InterruptedException();
        if (disconnected) throw new IOException("Bluetooth badge disconnected.");
        boolean started;
        if (Build.VERSION.SDK_INT >= 33) {
            started = gatt.writeCharacteristic(c, data, WRITE_TYPE_DEFAULT) == BluetoothStatusCodes.SUCCESS;
        } else {
            c.setWriteType(WRITE_TYPE_DEFAULT);
            started = c.setValue(data) && gatt.writeCharacteristic(c);
        }
        await(Event.WRITE, started, 5);
    }

    int writeProgram(byte[] data, DoubleConsumer progress) throws IOException, InterruptedException {
        BluetoothGattCharacteristic target = require(PROGRAM, DATA, PROPERTY_WRITE);
        return BadgeProgram.transfer(data, true, packet -> write(target, packet), progress);
    }

    @SuppressWarnings("deprecation")
    private void notifications(boolean enable) throws IOException, InterruptedException {
        BluetoothGattDescriptor descriptor = status.getDescriptor(CCC);
        if (descriptor == null || (enable && !gatt.setCharacteristicNotification(status, true))) {
            throw new IOException("Cannot subscribe to live frame acknowledgements.");
        }
        byte[] value = enable ? BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                : BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE;
        boolean started = Build.VERSION.SDK_INT >= 33
                ? gatt.writeDescriptor(descriptor, value) == BluetoothStatusCodes.SUCCESS
                : descriptor.setValue(value) && gatt.writeDescriptor(descriptor);
        await(Event.SUBSCRIBE, started, 5);
        if (!enable) gatt.setCharacteristicNotification(status, false);
    }

    void start() throws IOException, InterruptedException {
        status = require(LIVE, STATUS, PROPERTY_NOTIFY);
        control = require(LIVE, CONTROL, PROPERTY_WRITE);
        if (await(Event.MTU, gatt.requestMtu(185), 5).mtu < 92) {
            throw new IOException("Bluetooth MTU too small for 89-byte live frames.");
        }
        notifications(true);
        streaming = true;
        command(new byte[]{2, 0});
    }

    void command(byte[] data) throws IOException, InterruptedException {
        acknowledgements.clear();
        write(control, data);
        Integer ack = acknowledgements.poll(2, TimeUnit.SECONDS);
        if (disconnected) throw new IOException("Bluetooth badge disconnected.");
        if (ack == null) throw new IOException("Badge did not acknowledge the live command.");
        if (ack != 0) throw new IOException("Badge rejected the live command (" + ack + ").");
    }

    void stop() throws IOException, InterruptedException {
        if (!streaming || disconnected) return;
        streaming = false;
        command(new byte[]{2, 1});
        notifications(false);
    }

    @Override public void close() {
        if (gatt == null) return;
        try {
            stop();
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } catch (IOException | SecurityException ignored) {
            // Best effort when interrupted or disconnected. Explicit stop errors reach the editor.
        } finally {
            try {
                try {
                    gatt.disconnect();
                } finally {
                    gatt.close();
                }
            } catch (SecurityException revoked) {
                // Android has already revoked this app's access to the adapter.
            }
        }
    }
}
