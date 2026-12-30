package app.dotwave;

import java.io.IOException;
import java.util.Arrays;
import java.util.Base64;
import java.util.function.DoubleConsumer;

/** Validate at the native boundary, before opening a device or asking for permission. */
final class BadgeProgram {
    static final int CAPACITY = 8192;
    static final int MAX_EXPORT = 16 * 1024 * 1024;

    static byte[] decode(String data, int maxBytes) {
        if (data.length() > 4 * ((maxBytes + 2) / 3)) {
            throw new IllegalArgumentException("Data exceeds " + maxBytes + " bytes.");
        }
        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(data);
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Invalid base64 data.");
        }
        if (bytes.length > maxBytes) throw new IllegalArgumentException("Data too large.");
        return bytes;
    }

    static byte[] pin(String text) {
        if (!text.matches("[0-9]{4}")) {
            throw new IllegalArgumentException("Enter the four digits shown on your badge.");
        }
        byte[] pin = new byte[16];
        for (int i = 0; i < 4; i++) pin[i] = (byte) text.charAt(i);
        return pin;
    }

    /**
     * Allow only the live commands that stay in the badge's RAM. The same characteristic
     * also accepts 0x06, which writes the settings to flash. A show sends thousands of
     * packets, so nothing that wears the flash may pass here.
     */
    static byte[] liveCommand(byte[] data) {
        boolean mode = data.length == 2 && data[0] == 2 && (data[1] == 0 || data[1] == 1);
        return mode ? data : checkFrame(data);
    }

    static byte[] frame(String data) {
        return checkFrame(decode(data, 89));
    }

    private static byte[] checkFrame(byte[] frame) {
        if (frame.length != 89 || frame[0] != 3) {
            throw new IllegalArgumentException("Expected a 44 × 11 live frame.");
        }
        for (int i = 2; i < frame.length; i += 2) {
            if ((frame[i] & 0xf8) != 0) throw new IllegalArgumentException("Invalid live frame column.");
        }
        return frame;
    }

    static byte[] prepare(String data, boolean ble) {
        byte[] raw = decode(data, CAPACITY);
        if (raw.length < 64 || raw[0] != 'w' || raw[1] != 'a' || raw[2] != 'n' || raw[3] != 'g'
                || raw[4] != 0 || (raw[5] != 0 && raw[5] != 16 && raw[5] != 32 && raw[5] != 64)) {
            throw new IllegalArgumentException("Invalid badge header or brightness.");
        }
        int blocks = 0;
        for (int i = 0; i < 8; i++) {
            int settings = raw[8 + i] & 0xff;
            if ((settings >> 4) > 7 || (settings & 15) > 8) {
                throw new IllegalArgumentException("Invalid badge speed or display mode.");
            }
            blocks += ((raw[16 + i * 2] & 0xff) << 8) | (raw[17 + i * 2] & 0xff);
        }
        if (blocks == 0 || raw.length != 64 + 11 * blocks) {
            throw new IllegalArgumentException("Badge data does not match the eight message lengths.");
        }
        // Aligned BLE programs end with an extra blank packet, as in Badge Magic.
        int padded = ble ? (raw.length / 16 + 1) * 16 : ((raw.length + 63) / 64) * 64;
        return Arrays.copyOf(raw, Math.min(padded, CAPACITY));
    }

    /**
     * FOSSASIA firmware saves as soon as the last column has arrived and refuses the extra
     * blank packet, which would report a finished upload as failed.
     */
    static byte[] withoutBlankPacket(byte[] padded) {
        int blocks = 0;
        for (int i = 16; i < 32; i += 2) blocks += ((padded[i] & 0xff) << 8) | (padded[i + 1] & 0xff);
        return Arrays.copyOf(padded, Math.min(padded.length, (64 + 11 * blocks + 15) / 16 * 16));
    }

    interface Send {
        void packet(byte[] packet) throws IOException, InterruptedException;
    }

    static int transfer(byte[] padded, boolean ble, Send send, DoubleConsumer progress)
            throws IOException, InterruptedException {
        int size = ble ? 16 : 64;
        if (padded.length == 0 || padded.length > CAPACITY || padded.length % size != 0) {
            throw new IllegalArgumentException("Expected a complete set of badge packets.");
        }
        long start = System.nanoTime();
        long limit = (ble ? 480L : 30L) * 1_000_000_000;
        progress.accept(0);
        for (int offset = 0; offset < padded.length; offset += size) {
            // Raw USB OUT follows the libusb uploader's 100 ms settling interval.
            if (!ble || offset > 0) Thread.sleep(ble ? 120 : 100);
            if (Thread.interrupted()) throw new InterruptedException();
            if (System.nanoTime() - start > limit) throw new IOException("Badge transfer timed out.");
            send.packet(Arrays.copyOfRange(padded, offset, offset + size));
            progress.accept((offset + size) / (double) padded.length);
        }
        return padded.length;
    }
}
