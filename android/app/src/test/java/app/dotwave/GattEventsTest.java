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

    @Test public void namesThePinWhenTheBadgeRefusesAWrite() {
        events.response(WRITE, 14);
        IOException refused = assertThrows(IOException.class, () -> events.await(WRITE, true, 0));
        assertTrue(refused.getMessage().contains("PIN"));
        events.response(SERVICES, 14);
        IOException other = assertThrows(IOException.class, () -> events.await(SERVICES, true, 0));
        assertFalse(other.getMessage().contains("PIN"));
    }

    @Test public void aLostStatusDoesNotEndALiveSessionButAFailedWriteDoes() throws Exception {
        // FOSSASIA v0.2 can overwrite its own notification. The write response still arrives.
        events.command(enter, data -> events.response(WRITE, 0));
        events.await(WRITE, true, 0);
        assertThrows(IOException.class, () -> events.command(enter, data -> events.await(WRITE, true, 0)));
    }

    @Test public void unsolicitedMtuDoesNotConsumeAnotherResponseOrTriggerRenegotiation() throws Exception {
        events.mtuChanged(0, 517);
        events.response(SERVICES, 0);
        events.await(SERVICES, true, 0);
        events.growMtu(() -> { throw new AssertionError("MTU already negotiated"); });
        events.mtuChanged(1, 23);
        events.response(WRITE, 0);
        events.await(WRITE, true, 0);
    }

    @Test public void liveModeAcceptsAnyMtuBecauseLongFramesAreSentInParts() throws Exception {
        events.growMtu(() -> false);
        // FOSSASIA v0.2 never grants more than 64.
        events.growMtu(() -> {
            events.mtuChanged(0, 64);
            return true;
        });
        events.growMtu(() -> {
            events.mtuChanged(1, 23);
            return true;
        });
        assertThrows(IOException.class, () -> events.growMtu(() -> {
            events.disconnected(19);
            return true;
        }));
        assertThrows(IOException.class, () -> events.growMtu(() -> true));
    }
}
