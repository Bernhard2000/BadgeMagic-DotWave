package app.dotwave;

import android.os.Build;

import androidx.lifecycle.Lifecycle;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONObject;
import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.zip.ZipFile;

import static org.junit.Assert.*;

/** No USB handles or hardware changes. These exercise Android's JSON parser and the optional JNI ABI. */
@RunWith(AndroidJUnit4.class)
public class FirmwareTest {
    @Test public void leavingAppDismissesNativeConfirmationWithoutConsenting() throws Exception {
        CompletableFuture<Boolean> answer = new CompletableFuture<>();
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            app.onActivity(activity -> {
                activity.confirmFirmware(BuildConfig.FIRMWARE_IMAGES[0], "simulation").thenAccept(answer::complete);
                assertFalse(answer.isDone());
                assertFalse(activity.isInstalling());
            });
            app.moveToState(Lifecycle.State.CREATED);
            assertFalse(answer.get(5, TimeUnit.SECONDS));
            app.moveToState(Lifecycle.State.RESUMED);
            app.onActivity(activity -> assertFalse(activity.isInstalling()));
        }
    }

    private JSONObject sample() throws Exception {
        return new JSONObject().put("chip", "CH582").put("bootloader", "2.9").put("marker", "A")
                .put("uid", "not-for-renderer");
    }

    @Test public void restrictsProbeResultToDocumentedFields() throws Exception {
        JSONObject data = sample();
        JSONObject report = UsbFirmware.result(data.toString(), null);
        assertEquals(3, report.length());
        assertFalse(report.has("uid"));
        assertEquals("A", report.getString("marker"));
        assertThrows(IOException.class, () -> UsbFirmware.result(data.put("chip", "CH583").toString(), null));
        assertThrows(IOException.class, () -> UsbFirmware.result("{}", null));
        assertThrows(IOException.class, () -> UsbFirmware.result(null, null));
        IOException fault = assertThrows(IOException.class,
                () -> UsbFirmware.result(new JSONObject().put("error", "Read failed").toString(), null));
        assertEquals("Read failed", fault.getMessage());
    }

    @Test public void requiresVerificationAndSelectedImageEvenIfResetDisconnected() throws Exception {
        FirmwareImage image = BuildConfig.FIRMWARE_IMAGES[0];
        JSONObject data = sample().put("variant", image.id()).put("bytes", image.bytes())
                .put("version", BuildConfig.FIRMWARE_VERSION).put("verified", true).put("rebooted", false);
        JSONObject report = UsbFirmware.result(data.toString(), image);
        assertTrue(report.getBoolean("verified"));
        assertFalse(report.getBoolean("rebooted"));
        assertFalse(report.has("uid"));
        assertThrows(IOException.class, () -> UsbFirmware.result(data.toString(), BuildConfig.FIRMWARE_IMAGES[1]));
        assertThrows(IOException.class, () -> UsbFirmware.result(data.put("verified", false).toString(), image));
        data.put("verified", true).put("bytes", image.bytes() - 1);
        assertThrows(IOException.class, () -> UsbFirmware.result(data.toString(), image));
    }

    /** Simulated CH582 replies, served from memory only. Any other operation fails. */
    private static final class ProbeOnly implements BadgeIsp.Bulk {
        final List<Integer> commands = new ArrayList<>();
        private byte[] response;

        @Override public int transfer(boolean input, byte[] buffer, int timeoutMs) {
            if (input) {
                if (response == null || buffer.length < response.length) return -1;
                int count = response.length;
                System.arraycopy(response, 0, buffer, 0, count);
                response = null;
                return count;
            }
            if (response != null || commands.size() >= 10) return -1;
            int op = buffer[0] & 0xff;
            commands.add(op);
            byte[] payload;
            switch (op) {
                case 0xa1 -> payload = new byte[]{(byte) 0x82, 0x16};
                case 0xa7 -> {
                    payload = new byte[26];
                    payload[0] = 0x1f;
                    payload[15] = 2;
                    payload[16] = 4;
                }
                case 0xab -> payload = new byte[]{4, 0, 0x57, 0x41, 0x4e, 0};
                default -> { return -1; }
            }
            response = new byte[4 + payload.length];
            response[0] = (byte) op;
            response[2] = (byte) payload.length;
            System.arraycopy(payload, 0, response, 4, payload.length);
            return buffer.length;
        }
    }

    @Test public void nativeProbeRecognizesSimulatedCh582WithoutWriting() throws Exception {
        Assume.assumeTrue("Optional installer absent", BadgeIsp.AVAILABLE);
        ProbeOnly usb = new ProbeOnly();
        List<Double> progress = new ArrayList<>();
        BadgeIsp adapter = new BadgeIsp(usb, (stage, fraction) -> progress.add(fraction));
        JSONObject result = UsbFirmware.result(adapter.run(null), null);
        assertEquals("CH582", result.getString("chip"));
        assertEquals("02.40", result.getString("bootloader"));
        assertEquals("B", result.getString("marker"));
        assertEquals(Double.valueOf(0), progress.get(0));
        assertEquals(Double.valueOf(1), progress.get(progress.size() - 1));
        assertTrue(usb.commands.contains(0xa1) && usb.commands.contains(0xa7) && usb.commands.contains(0xab));
        for (int op : usb.commands) assertTrue(op == 0xa1 || op == 0xa7 || op == 0xab);
    }

    @Test public void nativeProbeReportsDisconnectedTransport() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        BadgeIsp adapter = new BadgeIsp((input, buffer, timeout) -> {
            calls.incrementAndGet();
            return -1;
        }, (stage, progress) -> {});
        if (!BadgeIsp.AVAILABLE) {
            String apk = InstrumentationRegistry.getInstrumentation().getTargetContext().getApplicationInfo().sourceDir;
            try (ZipFile zip = new ZipFile(apk)) {
                for (String abi : Build.SUPPORTED_ABIS) {
                    assertNull("Bundled installer could not be loaded for " + abi,
                            zip.getEntry("lib/" + abi + "/libdotwave_isp.so"));
                }
            }
            assertThrows(IOException.class, () -> adapter.run(null));
            assertEquals(0, calls.get());
            return;
        }
        try {
            String json = adapter.run(null);
            String message = new JSONObject(json).getString("error");
            assertTrue(message, message.contains("USB"));
        } catch (IOException expected) {
            assertNotNull(expected.getMessage());
        }
        assertTrue("The packaged JNI adapter must reach the test transport", calls.get() > 0);
    }
}
