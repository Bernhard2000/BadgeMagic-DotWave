package app.dotwave;

import androidx.annotation.Keep;

import java.io.IOException;
import java.util.Arrays;
import java.util.function.BiConsumer;

/** JNI calls these two callbacks synchronously on the device worker. Never expose them to the WebView. */
@Keep
final class BadgeIsp {
    static final boolean AVAILABLE = load();
    static final String UNAVAILABLE = "This Android build does not include a compatible firmware installer.";

    private static boolean load() {
        try {
            System.loadLibrary("dotwave_isp");
            return true;
        } catch (LinkageError | SecurityException unavailable) {
            // The editor and all normal badge operations still work without this optional library.
            return false;
        }
    }

    interface Bulk {
        int transfer(boolean input, byte[] buffer, int timeoutMs);
    }

    private final Bulk bulk;
    private final BiConsumer<String, Double> listener;

    BadgeIsp(Bulk bulk, BiConsumer<String, Double> listener) {
        this.bulk = bulk;
        this.listener = listener;
    }

    private native String runNative(int action, String variant, String sha256) throws IOException;

    String run(FirmwarePolicy.Image image) throws IOException {
        if (!AVAILABLE) throw new IOException(UNAVAILABLE);
        try {
            return image == null ? runNative(0, "", "") : runNative(1, image.id(), image.sha256());
        } catch (LinkageError e) {
            throw new IOException(UNAVAILABLE, e);
        }
    }

    byte[] exchange(byte[] request, int timeoutMs) throws IOException {
        if (request == null || request.length == 0 || request.length > 16384 || timeoutMs <= 0) {
            throw new IOException("Invalid bootloader exchange.");
        }
        if (bulk.transfer(false, request, timeoutMs) != request.length) {
            throw new IOException("Incomplete USB transfer to the bootloader. Check the cable and ISP mode.");
        }
        byte[] response = new byte[64];
        int received = bulk.transfer(true, response, timeoutMs);
        if (received <= 0 || received > response.length) {
            throw new IOException("No valid USB reply from the bootloader. Check the cable and ISP mode.");
        }
        return Arrays.copyOf(response, received);
    }

    void progress(String stage, double fraction) {
        if (stage != null && !stage.isEmpty() && fraction >= 0 && fraction <= 1) {
            listener.accept(stage, fraction);
        }
    }
}
