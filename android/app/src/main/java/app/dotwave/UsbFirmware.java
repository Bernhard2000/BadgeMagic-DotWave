package app.dotwave;

import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.function.BiConsumer;

/** Device worker only. Firmware uses its own enumeration, authorization and endpoint pair. */
final class UsbFirmware {
    private final MainActivity activity;
    private final UsbBadges permissions;
    private final UsbManager usb;
    private String scanned;

    UsbFirmware(MainActivity activity, UsbBadges permissions) {
        this.activity = activity;
        this.permissions = permissions;
        usb = activity.getSystemService(UsbManager.class);
    }

    private record Loader(UsbDevice device, UsbInterface port, UsbEndpoint out, UsbEndpoint in) {
        String id() {
            return "isp:" + device.getDeviceId() + ":" + port.getId();
        }
    }

    private record Inventory(List<UsbDevice> badges, List<Loader> loaders, int bootloaders) {
        Loader sole() {
            return badges.isEmpty() && bootloaders == 1 && loaders.size() == 1 ? loaders.get(0) : null;
        }
    }

    private Inventory enumerate() {
        List<UsbDevice> badges = new ArrayList<>();
        List<Loader> loaders = new ArrayList<>();
        int count = 0;
        if (usb != null) for (UsbDevice device : usb.getDeviceList().values()) {
            int vendor = device.getVendorId(), product = device.getProductId();
            if (vendor == 0x0416 && product == 0x5020) badges.add(device);
            if (vendor != 0x4348 || product != 0x55e0) continue;
            count++;
            for (int i = 0; i < device.getInterfaceCount(); i++) {
                UsbInterface port = device.getInterface(i);
                if (port.getAlternateSetting() != 0) continue;
                UsbEndpoint out = null, in = null;
                for (int j = 0; j < port.getEndpointCount(); j++) {
                    UsbEndpoint endpoint = port.getEndpoint(j);
                    if (endpoint.getType() != UsbConstants.USB_ENDPOINT_XFER_BULK) continue;
                    if (endpoint.getAddress() == 0x02) out = endpoint;
                    if (endpoint.getAddress() == 0x82) in = endpoint;
                }
                if (out != null && in != null) loaders.add(new Loader(device, port, out, in));
            }
        }
        return new Inventory(badges, loaders, count);
    }

    JSONObject status(boolean requestAccess) throws IOException, InterruptedException, JSONException {
        scanned = null;
        Inventory inventory = enumerate();
        if (requestAccess) {
            if (inventory.badges.size() != 1) throw new IOException("Connect one normal USB badge to read its version.");
            UsbDevice badge = inventory.badges.get(0);
            if (!usb.hasPermission(badge)) permissions.requestAccess(badge);
            inventory = enumerate();
            if (inventory.badges.size() != 1 || !badge.equals(inventory.badges.get(0))) {
                throw new IOException("Badge changed. Scan again.");
            }
            if (!usb.hasPermission(badge)) throw new IOException("USB access was denied.");
        }
        JSONArray badges = new JSONArray(), loaders = new JSONArray();
        for (UsbDevice device : inventory.badges) {
            boolean allowed = usb.hasPermission(device);
            String maker = device.getManufacturerName(), model = device.getProductName();
            String name = ((maker == null ? "" : maker) + " " + (model == null ? "" : model)).trim();
            String serial = allowed ? device.getSerialNumber() : null;
            var identity = FirmwarePolicy.identify(maker, model, serial);
            badges.put(new JSONObject()
                    .put("name", name.isEmpty() ? "USB LED badge" : name)
                    .put("detail", device.getDeviceName() + " · 0416:5020")
                    .put("family", identity.family()).put("version", identity.version())
                    .put("canRequestAccess", !allowed && inventory.badges.size() == 1));
        }
        Loader selected = inventory.sole();
        if (selected != null) scanned = selected.id();
        for (Loader loader : inventory.loaders) {
            loaders.put(new JSONObject().put("id", loader.id()).put("name", "WCH ISP bootloader")
                    .put("detail", loader.device.getDeviceName() + " · 4348:55e0")
                    .put("writable", selected != null));
        }
        JSONObject status = new JSONObject().put("available", BadgeIsp.AVAILABLE)
                .put("badges", badges).put("loaders", loaders);
        if (!BadgeIsp.AVAILABLE) status.put("reason", BadgeIsp.UNAVAILABLE);
        else if (inventory.bootloaders > 0 && !inventory.badges.isEmpty()) {
            status.put("available", false).put("reason",
                    "A normal badge and a separate bootloader are connected. Leave only the intended badge attached.");
        } else if (inventory.bootloaders > 0 && inventory.bootloaders != inventory.loaders.size()) {
            status.put("available", false).put("reason",
                    "Expected one WCH bootloader with bulk endpoints 02 and 82. Check the badge and scan again.");
        }
        return status;
    }

    private Loader find(String id) throws IOException {
        Inventory inventory = enumerate();
        Loader sole = inventory.sole();
        FirmwarePolicy.requireTarget(id, scanned, inventory.bootloaders, sole == null ? null : sole.id());
        return sole;
    }

    JSONObject run(String id, FirmwareImage image, BiConsumer<String, Double> progress)
            throws Exception {
        if (!BadgeIsp.AVAILABLE) throw new IOException(BadgeIsp.UNAVAILABLE);
        Loader loader = find(id);
        if (!usb.hasPermission(loader.device)) permissions.requestAccess(loader.device);
        loader = find(id);
        if (!usb.hasPermission(loader.device)) throw new IOException("USB bootloader access was denied.");
        if (Thread.interrupted()) throw new InterruptedException();
        if (image != null && !activity.confirmFirmware(image, loader.device.getDeviceName()).get()) {
            throw new IOException("Firmware installation cancelled.");
        }
        try {
            // Neither the permission prompt nor the explicit confirmation reserves a USB attachment.
            Loader current = find(id);
            if (!usb.hasPermission(current.device)) throw new IOException("USB access expired. Scan again.");
            UsbDeviceConnection connection = usb.openDevice(current.device);
            if (connection == null) throw new IOException("Cannot open the bootloader. Re-enter ISP mode.");
            try {
                if (!connection.claimInterface(current.port, false)) {
                    throw new IOException("Cannot claim the bootloader. Close other USB apps and re-enter ISP mode.");
                }
                try {
                    find(id);
                    BadgeIsp isp = new BadgeIsp((input, buffer, timeout) -> connection.bulkTransfer(
                            input ? current.in : current.out, buffer, buffer.length, timeout), progress);
                    return invoke(isp, image);
                } finally {
                    connection.releaseInterface(current.port);
                }
            } finally {
                connection.close();
            }
        } finally {
            if (image != null) {
                scanned = null;
                activity.endFirmware();
            }
        }
    }

    private static JSONObject invoke(BadgeIsp isp, FirmwareImage image) throws IOException {
        try {
            return result(isp.run(image), image);
        } catch (IOException | RuntimeException e) {
            String message = e.getMessage() == null ? "Firmware operation failed." : e.getMessage();
            if (image != null) message += " If the update was interrupted, re-enter ISP mode to recover.";
            throw new IOException(message, e);
        }
    }

    // Only the documented fields can cross the bridge. Do not pass through a UID or raw device data.
    static JSONObject result(String json, FirmwareImage image) throws IOException {
        try {
            if (json == null) throw new IOException("No response from the firmware installer.");
            JSONObject report = new JSONObject(json);
            if (report.has("error")) throw new IOException(report.getString("error"));
            String marker = report.getString("marker");
            if (!"CH582".equals(report.opt("chip"))
                    || !("A".equals(marker) || "B".equals(marker) || "unknown".equals(marker))
                    || !(report.opt("bootloader") instanceof String bootloader) || bootloader.isEmpty()) {
                throw new IOException("Unexpected bootloader identification.");
            }
            JSONObject result = new JSONObject().put("chip", "CH582")
                    .put("bootloader", bootloader).put("marker", marker);
            if (report.opt("board") instanceof Integer board && board >= 0 && board <= 255) result.put("board", board);
            if (image == null) return result;
            if (!Boolean.TRUE.equals(report.opt("verified")) || !(report.opt("rebooted") instanceof Boolean)
                    || !image.id().equals(report.opt("variant")) || !Integer.valueOf(image.bytes()).equals(report.opt("bytes"))
                    || !BuildConfig.FIRMWARE_VERSION.equals(report.opt("version"))) {
                throw new IOException("Could not verify the selected firmware image.");
            }
            return result.put("verified", true).put("rebooted", report.getBoolean("rebooted"))
                    .put("version", BuildConfig.FIRMWARE_VERSION).put("variant", image.id()).put("bytes", image.bytes());
        } catch (JSONException invalid) {
            throw new IOException("Invalid response from the firmware installer.", invalid);
        }
    }
}
