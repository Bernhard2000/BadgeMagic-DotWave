package app.dotwave;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.BluetoothStatusCodes;
import android.content.Context;
import android.os.Build;

import java.io.IOException;
import java.util.UUID;
import java.util.function.DoubleConsumer;
import java.util.function.Predicate;

import app.dotwave.GattEvents.Event;

import static android.bluetooth.BluetoothGattCharacteristic.PERMISSION_READ_ENCRYPTED;
import static android.bluetooth.BluetoothGattCharacteristic.PERMISSION_READ_ENCRYPTED_MITM;
import static android.bluetooth.BluetoothGattCharacteristic.PROPERTY_READ;
import static android.bluetooth.BluetoothGattCharacteristic.PROPERTY_WRITE;
import static android.bluetooth.BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT;

/** One connection, one operation at a time. */
@SuppressLint("MissingPermission") // MainActivity checks before scan and connection.
final class BadgeGatt extends BluetoothGattCallback implements AutoCloseable {
    private static UUID uuid(String id) { return UUID.fromString("0000" + id + "-0000-1000-8000-00805f9b34fb"); }
    private static final UUID PROGRAM = uuid("fee0"), DATA = uuid("fee1");
    private static final UUID DEVICE_INFO = uuid("180a"), FIRMWARE_REVISION = uuid("2a26");
    static final UUID LIVE = uuid("f055");
    private static final UUID CONTROL = uuid("f057");

    private final GattEvents events = new GattEvents();
    private BluetoothGatt gatt;
    private BluetoothGattCharacteristic control;
    private boolean streaming, pinSent;

    @Override public void onConnectionStateChange(BluetoothGatt g, int result, int state) {
        if (result != BluetoothGatt.GATT_SUCCESS || state == BluetoothProfile.STATE_DISCONNECTED) {
            events.disconnected(result);
        } else if (state == BluetoothProfile.STATE_CONNECTED) {
            events.response(Event.CONNECT, result);
        }
    }

    @Override public void onServicesDiscovered(BluetoothGatt g, int result) {
        events.response(Event.SERVICES, result);
    }

    @Override public void onMtuChanged(BluetoothGatt g, int mtu, int result) {
        events.mtuChanged(result, mtu);
    }

    @Override public void onCharacteristicWrite(BluetoothGatt g, BluetoothGattCharacteristic c, int result) {
        if (DATA.equals(c.getUuid()) || CONTROL.equals(c.getUuid())) {
            events.response(Event.WRITE, result);
        }
    }

    @SuppressWarnings("deprecation")
    @Override public void onCharacteristicRead(BluetoothGatt g, BluetoothGattCharacteristic c, int result) {
        onCharacteristicRead(g, c, c.getValue(), result);
    }

    @Override public void onCharacteristicRead(BluetoothGatt g, BluetoothGattCharacteristic c, byte[] value, int result) {
        if (FIRMWARE_REVISION.equals(c.getUuid()) && c.getService() != null
                && DEVICE_INFO.equals(c.getService().getUuid())) events.revision(result, value);
    }

    static BadgeGatt connect(Context context, BluetoothDevice device, byte[] pin)
            throws IOException, InterruptedException {
        BadgeGatt link = new BadgeGatt();
        try {
            link.gatt = device.connectGatt(context, false, link, BluetoothDevice.TRANSPORT_LE);
            link.events.await(Event.CONNECT, link.gatt != null, 12);
            link.events.await(Event.SERVICES, link.gatt.discoverServices(), 10);
            // FOSSASIA badges prefer 100 to 200 ms between radio events. A live frame takes several.
            link.gatt.requestConnectionPriority(BluetoothGatt.CONNECTION_PRIORITY_HIGH);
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
                link.pinSent = true;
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
                    ? "This badge does not support FOSSASIA live mode (F055/F057)."
                    : "This badge has no writable FEE0/FEE1 display service.");
        }
        return c;
    }

    String readFirmware() throws IOException, InterruptedException {
        return readFirmware(gatt.getService(DEVICE_INFO), gatt::readCharacteristic);
    }

    String readFirmware(BluetoothGattService info, Predicate<BluetoothGattCharacteristic> read)
            throws IOException, InterruptedException {
        BluetoothGattCharacteristic revision = info != null && DEVICE_INFO.equals(info.getUuid())
                ? info.getCharacteristic(FIRMWARE_REVISION) : null;
        if (revision == null || (revision.getProperties() & PROPERTY_READ) == 0) {
            throw new IOException("This badge does not expose a readable Bluetooth firmware version (180A/2A26).");
        }
        // Android does not always publish a remote peripheral's security requirements.
        if ((revision.getPermissions() & (PERMISSION_READ_ENCRYPTED | PERMISSION_READ_ENCRYPTED_MITM)) != 0) {
            throw new IOException("The firmware version requires protected access. Dotwave does not pair devices.");
        }
        if (Thread.interrupted()) throw new InterruptedException();
        if (events.isDisconnected()) throw new IOException("Bluetooth badge disconnected.");
        return events.awaitRevision(read.test(revision), 5);
    }

    @SuppressWarnings("deprecation")
    private void write(BluetoothGattCharacteristic c, byte[] data) throws IOException, InterruptedException {
        if (Thread.interrupted()) throw new InterruptedException();
        if (events.isDisconnected()) throw new IOException("Bluetooth badge disconnected.");
        boolean started;
        if (Build.VERSION.SDK_INT >= 33) {
            started = gatt.writeCharacteristic(c, data, WRITE_TYPE_DEFAULT) == BluetoothStatusCodes.SUCCESS;
        } else {
            c.setWriteType(WRITE_TYPE_DEFAULT);
            started = c.setValue(data) && gatt.writeCharacteristic(c);
        }
        events.await(Event.WRITE, started, 5);
    }

    int writeProgram(byte[] data, DoubleConsumer progress) throws IOException, InterruptedException {
        BluetoothGattCharacteristic target = require(PROGRAM, DATA, PROPERTY_WRITE);
        if (gatt.getService(LIVE) != null) {
            data = BadgeProgram.withoutBlankPacket(data);
            if (!pinSent) unlock(target);
        }
        return BadgeProgram.transfer(data, true, packet -> write(target, packet), progress);
    }

    /**
     * FOSSASIA v0.2 has no PIN setting and shows no PIN, yet refuses every upload until it has
     * received its initial code, 0000. Later versions fixed this, so never guess a code there.
     */
    private void unlock(BluetoothGattCharacteristic target) throws IOException, InterruptedException {
        try {
            if (FirmwarePolicy.needsInitialCode(readFirmware())) write(target, BadgeProgram.pin("0000"));
        } catch (IOException unreadableOrAlreadyUnlocked) {
            // The first program packet reports a badge that is really locked or gone.
        }
    }

    void start() throws IOException, InterruptedException {
        control = require(LIVE, CONTROL, PROPERTY_WRITE);
        events.growMtu(() -> gatt.requestMtu(185));
        streaming = true;
        command(new byte[]{2, 0});
    }

    void frame(String encoded) throws IOException, InterruptedException {
        command(BadgeProgram.frame(encoded));
    }

    void packet(byte[] frame) throws IOException, InterruptedException {
        command(frame);
    }

    /**
     * The write response confirms delivery. The badge would also report a status on F056, but that
     * only fails outside live mode and takes one more radio event for every frame.
     */
    private void command(byte[] data) throws IOException, InterruptedException {
        write(control, BadgeProgram.liveCommand(data));
    }

    void stop() throws IOException, InterruptedException {
        if (!streaming || events.isDisconnected()) return;
        streaming = false;
        command(new byte[]{2, 1});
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
