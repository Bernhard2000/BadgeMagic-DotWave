package app.dotwave;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.hardware.usb.UsbRequest;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.DoubleConsumer;

final class UsbBadges {
    private final Context context;
    private final UsbManager usb;

    UsbBadges(Context context) {
        this.context = context.getApplicationContext();
        usb = this.context.getSystemService(UsbManager.class);
    }

    private record Port(UsbDevice device, UsbInterface hid, UsbEndpoint out) {
        String id() {
            return "usb:" + device.getDeviceId() + ":" + hid.getId() + ":" + out.getAddress();
        }
    }

    private List<Port> attached() throws IOException {
        if (usb == null) throw new IOException("USB host mode is unavailable.");
        List<Port> ports = new ArrayList<>();
        for (UsbDevice device : usb.getDeviceList().values()) {
            if (device.getVendorId() != 0x0416 || device.getProductId() != 0x5020) continue;
            for (int i = 0; i < device.getInterfaceCount(); i++) {
                UsbInterface hid = device.getInterface(i);
                if (hid.getInterfaceClass() != UsbConstants.USB_CLASS_HID
                        || hid.getAlternateSetting() != 0) continue;
                for (int j = 0; j < hid.getEndpointCount(); j++) {
                    UsbEndpoint ep = hid.getEndpoint(j);
                    if (ep.getDirection() == UsbConstants.USB_DIR_OUT
                            && ep.getType() == UsbConstants.USB_ENDPOINT_XFER_INT
                            && ep.getMaxPacketSize() == 64) {
                        ports.add(new Port(device, hid, ep));
                    }
                }
            }
        }
        return ports;
    }

    JSONArray scan() throws IOException, JSONException {
        JSONArray results = new JSONArray();
        for (Port port : attached()) {
            String name = port.device.getProductName();
            results.put(new JSONObject().put("id", port.id())
                    .put("name", name == null || name.isEmpty() ? "USB LED badge" : name)
                    .put("detail", port.device.getDeviceName() + " · 0416:5020")
                    .put("writable", true));
        }
        return results;
    }

    private Port find(String id) throws IOException {
        for (Port port : attached()) if (port.id().equals(id)) return port;
        throw new IOException("USB badge disconnected or replaced. Scan again.");
    }

    private void requestAccess(UsbDevice device) throws InterruptedException, IOException {
        // Use the broadcast as a wake-up only. Recheck permission with the system afterwards.
        String action = context.getPackageName() + ".USB." + UUID.randomUUID();
        CountDownLatch answered = new CountDownLatch(1);
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) {
                if (action.equals(intent.getAction())) answered.countDown();
            }
        };
        Intent callback = new Intent(action).setPackage(context.getPackageName());
        PendingIntent pending = PendingIntent.getBroadcast(context, 0, callback,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_ONE_SHOT);
        if (Build.VERSION.SDK_INT >= 33) {
            context.registerReceiver(receiver, new IntentFilter(action), Context.RECEIVER_NOT_EXPORTED);
        } else {
            context.registerReceiver(receiver, new IntentFilter(action));
        }
        try {
            usb.requestPermission(device, pending);
            if (!answered.await(90, TimeUnit.SECONDS)) throw new IOException("USB permission timed out.");
        } finally {
            pending.cancel();
            context.unregisterReceiver(receiver);
        }
    }

    int write(String id, byte[] data, DoubleConsumer progress) throws IOException, InterruptedException {
        UsbDevice device = find(id).device;
        if (!usb.hasPermission(device)) requestAccess(device);
        Port port = find(id);
        if (!usb.hasPermission(port.device)) throw new IOException("USB access was denied.");
        if (Thread.interrupted()) throw new InterruptedException();
        UsbDeviceConnection connection = usb.openDevice(port.device);
        if (connection == null) throw new IOException("Cannot open USB badge. Scan again.");
        try {
            if (!connection.claimInterface(port.hid, true)) {
                throw new IOException("Cannot claim USB badge. Close other badge apps and reconnect.");
            }
            UsbRequest request = new UsbRequest();
            try {
                if (!request.initialize(connection, port.out)) {
                    throw new IOException("Cannot open the USB interrupt endpoint.");
                }
                ByteBuffer buffer = ByteBuffer.allocateDirect(64);
                return BadgeProgram.transfer(data, false, packet -> {
                    buffer.clear();
                    buffer.put(packet);
                    buffer.flip();
                    if (!request.queue(buffer)) throw new IOException("USB badge rejected the report.");
                    try {
                        if (connection.requestWait(2000) != request || buffer.hasRemaining()) {
                            throw new IOException("Incomplete USB report. Reconnect and resend.");
                        }
                    } catch (TimeoutException ex) {
                        request.cancel();
                        throw new IOException("USB badge timed out. Reconnect and resend.");
                    }
                }, progress);
            } finally {
                request.close();
                connection.releaseInterface(port.hid);
            }
        } finally {
            connection.close();
        }
    }
}
