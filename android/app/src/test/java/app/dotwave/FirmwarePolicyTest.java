package app.dotwave;

import org.junit.Test;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;

import static org.junit.Assert.*;

public class FirmwarePolicyTest {
    @Test public void bleRevisionStripsOnlyTheBoardPrefixAndPadding() {
        for (String advertised : new String[]{"(C) v0.2-0-g8e11ff4", "v0.2-0-g8e11ff4", "  v0.2-0-g8e11ff4 \0\0"}) {
            assertEquals("v0.2-0-g8e11ff4", FirmwarePolicy.bleVersion(advertised.getBytes(StandardCharsets.US_ASCII)));
        }
        for (String version : new String[]{"v0.2", "1.2.3", "V1.0-rc.2", "v0.2-1-g8e11ff4-dirty",
                "v0.2-5-ge68f6f4-dotwave1"}) {
            assertEquals(version, FirmwarePolicy.bleVersion(version.getBytes(StandardCharsets.US_ASCII)));
        }
    }

    @Test public void sendsTheInitialCodeOnlyToTheReleaseThatNeedsIt() {
        for (String affected : new String[]{"v0.2", "v0.2-0-g8e11ff4"}) {
            assertTrue(FirmwarePolicy.needsInitialCode(affected));
        }
        for (String other : new String[]{"v0.1", "v0.2-1-gd85683b", "v0.2-5-ge68f6f4-dotwave1", "v0.2-10-g8e11ff4", "v0.2.1", "v0.20", "v0.3"}) {
            assertFalse(FirmwarePolicy.needsInitialCode(other));
        }
    }

    @Test public void bleRevisionDoesNotExposeHardwareIdsBinaryDataOrTrailingFields() {
        for (String invalid : new String[]{"", "12345678", "A1:23:45:67:89:AB", "v0.2 UID 123", "v0.2+serial",
                "v0.2\0uid", "BM1144 fw: v0.2", "foo 1.0", "v0.2\n", "v0.2\u00ff", "v0.2" + "\0".repeat(45)}) {
            assertNull(FirmwarePolicy.bleVersion(invalid.getBytes(StandardCharsets.UTF_8)));
        }
        assertNull(FirmwarePolicy.bleVersion(null));
    }

    @Test public void reportsOnlyDescriptorEvidenceAndNeverAChipUid() {
        var stock = new FirmwarePolicy.Identity("stock", null);
        var open = new FirmwarePolicy.Identity("open", null);
        assertEquals(stock, FirmwarePolicy.identify("wch.cn", "CH583", "123456789"));
        assertEquals(stock, FirmwarePolicy.identify(null, "wch.cn CH583", null));
        assertEquals(open, FirmwarePolicy.identify("FOSSASIA WAS HERE", null, null));
        assertEquals(open, FirmwarePolicy.identify(null, "LED Badge Magic", "BM1144 fw: v0.2 UID 1234"));
        assertEquals(open, FirmwarePolicy.identify(null, "LED Badge Magic", "BM1144-C fw: 01983aaffec"));
        assertEquals("v0.2", FirmwarePolicy.identify(null, "LED Badge Magic", "BM1144-C fw: v0.2").version());
        assertEquals("v0.2", FirmwarePolicy.identify(null, null, "BM1144 fw: v0.2\0").version());
        assertEquals(new FirmwarePolicy.Identity("unknown", null),
                FirmwarePolicy.identify(null, "CH583", "fw: v0.2"));
    }

    @Test public void onlyBundledStandaloneImagesWithExactConsentAndHash() throws Exception {
        Set<String> names = new HashSet<>(), versions = new HashSet<>(), pairs = new HashSet<>();
        for (var image : BuildConfig.FIRMWARE_IMAGES) {
            names.add(image.id());
            versions.add(image.version());
            assertTrue(pairs.add(image.version() + image.id()));
            assertTrue(image.sha256().matches("[0-9a-f]{64}"));
            assertTrue(image.bytes() > 0);
            assertSame(image, FirmwarePolicy.select(image.id(), image.sha256(), "FLASH"));
            assertThrows(IOException.class, () -> FirmwarePolicy.select(image.id(), image.sha256(), "flash"));
            assertThrows(IOException.class, () -> FirmwarePolicy.select(image.id(), image.sha256(), "FLASH "));
            assertThrows(IOException.class, () -> FirmwarePolicy.select(image.id() + "-slotA", image.sha256(), "FLASH"));
            assertThrows(IOException.class, () -> FirmwarePolicy.select(image.id(), image.sha256().toUpperCase(), "FLASH"));
            assertThrows(IOException.class, () -> FirmwarePolicy.select(image.id(), "0".repeat(64), "FLASH"));
        }
        assertEquals(Set.of("micro-usb-gen1-2key", "micro-usb-gen1-4key", "usb-c-gen2-2key",
                "usb-c-gen2-2key-key2-top", "usb-c-gen2-4key", "usb-c-gen3-2key", "usb-c-gen3-4key"), names);
        assertEquals(Set.of("v0.2-5-ge68f6f4-dotwave1", "v0.2"), versions);
        assertEquals(14, pairs.size());
    }

    @Test public void onlyAcceptsSoleScannedAndStillAttachedTarget() throws Exception {
        FirmwarePolicy.requireTarget("one", "one", 1, "one");
        assertThrows(IOException.class, () -> FirmwarePolicy.requireTarget("one", null, 1, "one"));
        assertThrows(IOException.class, () -> FirmwarePolicy.requireTarget("one", "one", 1, "two"));
        assertThrows(IOException.class, () -> FirmwarePolicy.requireTarget("one", "one", 0, null));
        assertThrows(IOException.class, () -> FirmwarePolicy.requireTarget("one", "one", 2, "one"));
        assertThrows(IOException.class, () -> FirmwarePolicy.requireTarget("other", "one", 1, "one"));
    }
}
