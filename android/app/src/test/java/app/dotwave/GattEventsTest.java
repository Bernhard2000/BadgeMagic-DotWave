package app.dotwave;

import org.junit.Test;
import java.io.IOException;

import static app.dotwave.GattEvents.Event.*;
import static org.junit.Assert.*;

public class GattEventsTest {
    private final GattEvents events = new GattEvents();
    private final byte[] enter = {2, 0};

    @Test public void revisionReadsSnapshotTheCallbackAndCheckStatus() throws Exception {
        byte[] value = {'v', '0', '.', '2'};
        events.revision(0, value);
        value[3] = '3';
        assertEquals("v0.2", events.awaitRevision(true, 0));
        assertThrows(IOException.class, () -> events.awaitRevision(true, 0));
        assertThrows(IOException.class, () -> events.awaitRevision(false, 0));
        events.revision(5, value);
        assertThrows(IOException.class, () -> events.awaitRevision(true, 0));
        events.revision(0, null);
        assertThrows(IOException.class, () -> events.awaitRevision(true, 0));
        events.response(WRITE, 0);
        assertThrows(IOException.class, () -> events.awaitRevision(true, 0));
        events.revision(0, value);
        events.disconnected(19);
        assertThrows(IOException.class, () -> events.awaitRevision(true, 0));
    }

    @Test public void acceptsNotificationBeforeOrAfterWriteResponse() throws Exception {
        for (boolean early : new boolean[]{true, false}) {
            events.command(enter, data -> {
                assertArrayEquals(enter, data);
                if (early) events.notification(new byte[]{0});
                events.response(WRITE, 0);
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

    @Test public void validatesInitiationEventTypeTimeoutAndStatus() throws Exception {
        assertThrows(IOException.class, () -> events.await(WRITE, false, 0));
        assertThrows(IOException.class, () -> events.await(WRITE, true, 0));
        events.response(SERVICES, 0);
        assertThrows(IOException.class, () -> events.await(WRITE, true, 0));
        events.response(WRITE, 14);
        assertThrows(IOException.class, () -> events.await(WRITE, true, 0));
    }

    @Test public void unsolicitedMtuDoesNotConsumeAnotherResponseOrTriggerRenegotiation() throws Exception {
        events.mtuChanged(0, 517);
        events.response(SERVICES, 0);
        events.await(SERVICES, true, 0);
        events.requireLiveMtu(() -> { throw new AssertionError("MTU already negotiated"); });
        events.mtuChanged(1, 23);
        events.response(WRITE, 0);
        events.await(WRITE, true, 0);
    }

    @Test public void checksAttHeaderFitsAndHandlesMtuFailureAndDisconnect() throws Exception {
        assertThrows(IOException.class, () -> events.requireLiveMtu(() -> false));
        assertThrows(IOException.class, () -> events.requireLiveMtu(() -> {
            events.mtuChanged(0, 91);
            return true;
        }));
        assertThrows(IOException.class, () -> events.requireLiveMtu(() -> {
            events.mtuChanged(1, 517);
            return true;
        }));
        events.requireLiveMtu(() -> {
            events.mtuChanged(0, 92);
            return true;
        });
        events.disconnected(19);
        assertThrows(IOException.class, () -> events.requireLiveMtu(() -> true));
    }
}
