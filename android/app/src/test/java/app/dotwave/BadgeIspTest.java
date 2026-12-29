package app.dotwave;

import org.junit.Test;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

import static org.junit.Assert.*;

public class BadgeIspTest {
    @Test public void exchangesFullRequestAndUsesActualResponseLength() throws Exception {
        byte[] request = {1, 2, 3};
        for (int length : new int[]{1, 5, 64}) {
            List<Boolean> calls = new ArrayList<>();
            BadgeIsp isp = new BadgeIsp((input, buffer, timeout) -> {
                calls.add(input);
                assertEquals(5000, timeout);
                if (!input) {
                    assertArrayEquals(request, buffer);
                    return request.length;
                }
                assertEquals(64, buffer.length);
                buffer[length - 1] = 45;
                return length;
            }, (stage, fraction) -> fail());
            byte[] response = isp.exchange(request, 5000);
            assertEquals(length, response.length);
            assertEquals(45, response[length - 1]);
            assertEquals(List.of(false, true), calls);
        }
    }

    @Test public void rejectsShortWritesWithoutReadingOrRetrying() {
        List<Boolean> calls = new ArrayList<>();
        BadgeIsp isp = new BadgeIsp((input, buffer, timeout) -> {
            calls.add(input);
            return 1;
        }, (stage, fraction) -> fail());
        assertThrows(IOException.class, () -> isp.exchange(new byte[2], 5000));
        assertEquals(List.of(false), calls);
    }

    @Test public void rejectsMissingReplyAndInvalidRequests() {
        for (int count : new int[]{-1, 0, 65}) {
            BadgeIsp isp = new BadgeIsp((in, data, timeout) -> in ? count : data.length, (s, p) -> fail());
            assertThrows(IOException.class, () -> isp.exchange(new byte[2], 5000));
        }
        BadgeIsp invalid = new BadgeIsp((in, data, timeout) -> { throw new AssertionError(); }, (s, p) -> fail());
        assertThrows(IOException.class, () -> invalid.exchange(new byte[2], 0));
        assertThrows(IOException.class, () -> invalid.exchange(new byte[0], 5000));
    }

    @Test public void relaysOnlyRealBoundedProgress() {
        List<String> stages = new ArrayList<>();
        BadgeIsp isp = new BadgeIsp((in, data, timeout) -> { throw new AssertionError(); },
                (s, p) -> stages.add(s + " " + p));
        isp.progress("Checking chip", 0);
        isp.progress("Writing", .25);
        isp.progress("Verifying", 1);
        isp.progress("Bad", Double.NaN);
        isp.progress("Bad", -1);
        isp.progress("Bad", 1.5);
        assertEquals(List.of("Checking chip 0.0", "Writing 0.25", "Verifying 1.0"), stages);
    }
}
