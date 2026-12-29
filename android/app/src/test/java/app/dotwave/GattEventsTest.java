package app.dotwave;

import org.junit.Test;
import java.io.IOException;

import static app.dotwave.GattEvents.Event.*;
import static org.junit.Assert.*;

public class GattEventsTest {
    private final GattEvents events = new GattEvents();
    private final byte[] enter = {2, 0};

    @Test public void acceptsNotificationBeforeOrAfterWriteResponse() throws Exception {
        for (boolean early : new boolean[]{true, false}) {
            events.command(enter, data -> {
                assertArrayEquals(enter, data);
                if (early) events.notification(new byte[]{0});
                events.response(WRITE, 0, 0);
                events.await(WRITE, true, 0);
                if (!early) events.notification(new byte[]{0});
            });
        }
    }

    @Test public void rejectsStaleNotificationAndReportsTheCurrentBadgeError() {
        events.notification(new byte[]{0});
        IOException error = assertThrows(IOException.class, () -> events.command(enter,
                data -> events.notification(new byte[]{(byte) 255})));
        assertTrue(error.getMessage().contains("255"));
    }

    @Test public void disconnectWakesBothWaitsAndOverridesPendingSuccess() {
        assertThrows(IOException.class, () -> events.command(enter, data -> {
            events.notification(new byte[]{0});
            events.disconnected(19);
        }));
        assertTrue(events.isDisconnected());
        assertThrows(IOException.class, () -> events.await(WRITE, true, 0));
    }

    @Test public void validatesInitiationEventTypeTimeoutStatusAndMtu() throws Exception {
        assertThrows(IOException.class, () -> events.await(WRITE, false, 0));
        assertThrows(IOException.class, () -> events.await(WRITE, true, 0));
        events.response(SERVICES, 0, 0);
        assertThrows(IOException.class, () -> events.await(WRITE, true, 0));
        events.response(WRITE, 14, 0);
        assertThrows(IOException.class, () -> events.await(WRITE, true, 0));
        events.response(MTU, 0, 185);
        assertEquals(185, events.await(MTU, true, 0));
    }
}
