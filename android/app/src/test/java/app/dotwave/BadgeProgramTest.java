package app.dotwave;

import org.junit.Test;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;

import static org.junit.Assert.*;

public class BadgeProgramTest {
    private static byte[] program(int blocks) {
        byte[] raw = new byte[64 + blocks * 11];
        System.arraycopy(new byte[]{'w', 'a', 'n', 'g', 0, 0x40}, 0, raw, 0, 6);
        raw[15] = 0x78;
        raw[30] = (byte) (blocks >> 8);
        raw[31] = (byte) blocks;
        Arrays.fill(raw, 64, raw.length, (byte) 0xf3);
        return raw;
    }

    private static String encode(byte[] bytes) {
        return Base64.getEncoder().encodeToString(bytes);
    }

    @Test public void fitsMaximumAndPadsByTransport() {
        for (int n : new int[]{1, 16, 64, 256, 738}) {
            byte[] raw = program(n);
            for (boolean ble : new boolean[]{true, false}) {
                byte[] padded = BadgeProgram.prepare(encode(raw), ble);
                int length = ble ? raw.length + 16 - raw.length % 16 : (raw.length + 63) / 64 * 64;
                assertTrue(length <= 8192);
                assertArrayEquals(Arrays.copyOf(raw, length), padded);
            }
        }
        assertThrows(IllegalArgumentException.class, () -> BadgeProgram.prepare(encode(program(739)), false));
    }

    @Test public void openFirmwareGetsNoPacketAfterTheLastColumn() {
        for (int n : new int[]{1, 15, 16, 32, 256, 738}) {
            byte[] raw = program(n);
            byte[] sent = BadgeProgram.withoutBlankPacket(BadgeProgram.prepare(encode(raw), true));
            assertEquals((raw.length + 15) / 16 * 16, sent.length);
            assertArrayEquals(Arrays.copyOf(raw, sent.length), sent);
        }
    }

    @Test public void sumsBigEndianLengthsAcrossSlots() {
        byte[] raw = program(280);
        raw[17] = 24;
        raw[31] = 0;
        for (int brightness : new int[]{0, 16, 32, 64}) {
            raw[5] = (byte) brightness;
            assertEquals(3200, BadgeProgram.prepare(encode(raw), false).length);
        }
    }

    @Test public void rejectsMalformedProgramBeforeOpeningDevice() {
        for (int i : new int[]{0, 1, 2, 3, 4, 5, 8, 15, 16, 31}) {
            byte[] raw = program(1);
            raw[i] = (byte) 0xff;
            assertThrows(IllegalArgumentException.class, () -> BadgeProgram.prepare(encode(raw), true));
        }
        for (String invalid : List.of("!", "", encode(program(0)), encode(Arrays.copyOf(program(2), 75)))) {
            assertThrows(IllegalArgumentException.class, () -> BadgeProgram.prepare(invalid, false));
        }
        assertThrows(IllegalArgumentException.class, () -> BadgeProgram.decode("AAAA", 2));
    }

    @Test public void preservesLeadingZerosInExplicitDisplayPin() {
        assertArrayEquals(Arrays.copyOf(new byte[]{'0', '1', '2', '3'}, 16), BadgeProgram.pin("0123"));
        for (String invalid : List.of("", "123", "12345", "-123", "١٢٣٤")) {
            assertThrows(IllegalArgumentException.class, () -> BadgeProgram.pin(invalid));
        }
    }

    @Test public void onlyAcceptsFrameCommandsAndElevenBitColumns() {
        byte[] frame = new byte[89];
        frame[0] = 3;
        frame[87] = (byte) 0xff;
        frame[88] = 7;
        assertArrayEquals(frame, BadgeProgram.frame(encode(frame)));
        frame[88] = 8;
        assertThrows(IllegalArgumentException.class, () -> BadgeProgram.frame(encode(frame)));
        frame[88] = 0;
        frame[0] = 2;
        assertThrows(IllegalArgumentException.class, () -> BadgeProgram.frame(encode(frame)));
        assertThrows(IllegalArgumentException.class, () -> BadgeProgram.frame(encode(new byte[88])));
    }

    @Test public void sendsUnnumberedReportsInOrderAndCountsCompletions() throws Exception {
        byte[] payload = BadgeProgram.prepare(encode(program(1)), false);
        List<byte[]> reports = new ArrayList<>();
        List<Double> progress = new ArrayList<>();
        assertEquals(128, BadgeProgram.transfer(payload, false, reports::add, progress::add));
        assertEquals(List.of(0d, 0.5d, 1d), progress);
        assertArrayEquals(Arrays.copyOfRange(payload, 0, 64), reports.get(0));
        assertArrayEquals(Arrays.copyOfRange(payload, 64, 128), reports.get(1));
    }

    @Test public void refusesShortOrOversizedReportsBeforeSending() {
        for (boolean ble : new boolean[]{true, false}) {
            for (int length : new int[]{0, 15, 63, 8256}) {
                assertThrows(IllegalArgumentException.class,
                        () -> BadgeProgram.transfer(new byte[length], ble, bytes -> fail(), p -> fail()));
            }
        }
    }

    @Test public void cancellationWhileUsbSettlesDoesNotQueueTheNextReport() {
        List<Double> progress = new ArrayList<>();
        assertThrows(InterruptedException.class, () -> BadgeProgram.transfer(new byte[128], false,
                packet -> Thread.currentThread().interrupt(), progress::add));
        assertEquals(List.of(0d, 0.5d), progress);
    }

    @Test public void failureAndCancellationHaltTransfer() {
        List<Double> progress = new ArrayList<>();
        assertThrows(IOException.class, () -> BadgeProgram.transfer(new byte[128], false,
                packet -> { throw new IOException("Unplugged"); }, progress::add));
        assertEquals(List.of(0d), progress);
        progress.clear();
        assertThrows(InterruptedException.class, () -> BadgeProgram.transfer(new byte[32], true,
                packet -> Thread.currentThread().interrupt(), progress::add));
        assertEquals(List.of(0d, 0.5d), progress);
    }

    @Test public void liveCommandsNeverReachFlash() {
        byte[] frame = new byte[89];
        frame[0] = 3;
        for (byte[] allowed : new byte[][]{{2, 0}, {2, 1}, frame}) {
            assertArrayEquals(allowed, BadgeProgram.liveCommand(allowed));
        }
        for (int command = 0; command < 256; command++) {
            byte[] single = {(byte) command};
            assertThrows(IllegalArgumentException.class, () -> BadgeProgram.liveCommand(single));
            byte[] full = new byte[89];
            full[0] = (byte) command;
            if (command != 3) assertThrows(IllegalArgumentException.class, () -> BadgeProgram.liveCommand(full));
        }
    }
}
