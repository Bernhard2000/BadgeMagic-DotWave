package app.dotwave;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanRecord;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.location.LocationManager;
import android.os.Build;
import android.os.ParcelUuid;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.DoubleConsumer;

/** Only scan and connect after MainActivity grants the OS-specific runtime permissions. */
@SuppressLint("MissingPermission")
final class BleBadges {
    private final Context context;
    private final Map<String, Candidate> found = new LinkedHashMap<>();
    private record Candidate(BluetoothDevice device, String name) {}

    BleBadges(Context context) {
        this.context = context.getApplicationContext();
    }

    private BluetoothAdapter adapter() throws IOException {
        BluetoothManager manager = context.getSystemService(BluetoothManager.class);
        BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
        if (adapter == null) throw new IOException("Bluetooth LE is unavailable.");
        if (!adapter.isEnabled()) throw new IOException("Turn on Bluetooth, then scan again.");
        return adapter;
    }

    JSONArray scan() throws InterruptedException, IOException, JSONException {
        found.clear();
        BluetoothLeScanner scanner = adapter().getBluetoothLeScanner();
        if (scanner == null) throw new IOException("Bluetooth LE scanning is unavailable.");
        if (Build.VERSION.SDK_INT >= 28 && Build.VERSION.SDK_INT < 31
                && !context.getSystemService(LocationManager.class).isLocationEnabled()) {
            throw new IOException("Turn on Location in Android settings for Bluetooth scanning.");
        }
        Discovery discovery = new Discovery();
        ScanSettings settings = new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build();
        scanner.startScan(null, settings, discovery);
        try {
            if (discovery.failed.await(5, TimeUnit.SECONDS)) {
                throw new IOException("Bluetooth scan failed (" + discovery.code + "). Try again shortly.");
            }
        } finally {
            scanner.stopScan(discovery);
        }
        synchronized (discovery) {
            found.putAll(discovery.results);
        }
        JSONArray devices = new JSONArray();
        for (Map.Entry<String, Candidate> entry : found.entrySet()) {
            Candidate c = entry.getValue();
            devices.put(new JSONObject().put("id", entry.getKey()).put("name", c.name)
                    .put("detail", c.device.getAddress()).put("writable", true));
        }
        return devices;
    }

    private static final class Discovery extends ScanCallback {
        final Map<String, Candidate> results = new LinkedHashMap<>();
        final CountDownLatch failed = new CountDownLatch(1);
        int code;

        @Override public synchronized void onScanResult(int callbackType, ScanResult result) {
            ScanRecord record = result.getScanRecord();
            if (record == null) return;
            BluetoothDevice device = result.getDevice();
            String name = record.getDeviceName();
            if (name == null) name = device.getName();
            String normalized = name == null ? "" : name.toLowerCase(Locale.ROOT).replaceAll("[ _-]", "");
            // Other products also advertise FEE0. Require a badge name or the live service.
            boolean live = record.getServiceUuids() != null
                    && record.getServiceUuids().contains(new ParcelUuid(BadgeGatt.LIVE));
            if (!live && !normalized.startsWith("lsled") && !normalized.startsWith("vblab")
                    && !normalized.startsWith("ledbadge") && !normalized.startsWith("badgemagic")) return;
            results.put("ble:" + device.getAddress(),
                    new Candidate(device, normalized.isEmpty() ? "BLE LED badge" : name));
        }

        @Override public void onScanFailed(int errorCode) {
            code = errorCode;
            failed.countDown();
        }
    }

    BluetoothDevice selected(String id) throws IOException {
        Candidate candidate = found.get(id);
        if (candidate == null) throw new IOException("Select a Bluetooth badge from a new scan.");
        return candidate.device;
    }

    BadgeGatt connect(String id, byte[] pin) throws IOException, InterruptedException {
        BluetoothDevice device = selected(id);
        adapter();
        if (Thread.interrupted()) throw new InterruptedException();
        return BadgeGatt.connect(context, device, pin);
    }

    int write(String id, byte[] pin, byte[] program, DoubleConsumer progress)
            throws IOException, InterruptedException {
        try (BadgeGatt session = connect(id, pin)) {
            return session.writeProgram(program, progress);
        }
    }
}
