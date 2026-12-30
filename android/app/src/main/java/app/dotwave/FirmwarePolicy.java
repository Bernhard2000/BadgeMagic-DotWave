package app.dotwave;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Only firmware hints, never a hardware compatibility verdict. */
final class FirmwarePolicy {
    record Identity(String family, String version) {}

    private static final Pattern SERIAL = Pattern.compile(
            "^BM1144(?:-C)?\\s+fw:\\s*(v?[0-9]{1,4}(?:\\.[0-9]{1,4}){1,3}(?:[-+][0-9a-zA-Z._-]{1,24})?)$", Pattern.CASE_INSENSITIVE);
    // FOSSASIA prepends "(C)" on USB-C boards and can append git describe output.
    // Dotwave marks its own change to the bundled development build.
    // Reject arbitrary characteristic text, serial numbers and extra fields.
    private static final Pattern BLE_VERSION = Pattern.compile(
            " *(?:\\(C\\) +)?(v?[0-9]{1,4}(?:\\.[0-9]{1,4}){1,3}"
                    + "(?:-(?:alpha|beta|rc|dev)\\.?[0-9]{0,3})?(?:-[0-9]{1,6}-g[0-9a-f]{7,12})?"
                    + "(?:-dirty|-dotwave[0-9]{1,3})?) *\\x00*", Pattern.CASE_INSENSITIVE);

    static String bleVersion(byte[] value) {
        if (value == null || value.length == 0 || value.length > 48) return null;
        Matcher tag = BLE_VERSION.matcher(new String(value, StandardCharsets.US_ASCII));
        return tag.matches() ? tag.group(1) : null;
    }

    /** Only release v0.2 itself. Its PIN menu is hidden, so 0000 never opens a protected badge. */
    static boolean needsInitialCode(String version) {
        return version.matches("v0\\.2(-0-g[0-9a-f]+)?");
    }

    static Identity identify(String vendor, String product, String serial) {
        String maker = vendor == null ? "" : vendor.trim().toLowerCase(Locale.ROOT);
        String model = product == null ? "" : product.trim().toLowerCase(Locale.ROOT);
        Matcher tag = SERIAL.matcher(serial == null ? "" : serial.trim());
        if (tag.matches()) return new Identity("open", tag.group(1));
        if (maker.startsWith("fossasia") || model.equals("led badge magic")) {
            return new Identity("open", null);
        }
        if ((maker.equals("wch.cn") && model.equals("ch583")) || model.equals("wch.cn ch583")) {
            return new Identity("stock", null);
        }
        return new Identity("unknown", null);
    }

    static FirmwareImage select(String variant, String digest, String confirm) throws IOException {
        if (!"FLASH".equals(confirm)) throw new IOException("Type FLASH to confirm installation.");
        for (FirmwareImage image : BuildConfig.FIRMWARE_IMAGES) {
            if (image.id().equals(variant) && image.sha256().equals(digest)) return image;
        }
        throw new IOException("Choose a firmware variant from the bundled release. The image or checksum did not match.");
    }

    // Only the most recent, unambiguous scan can authorize a USB open.
    static void requireTarget(String selected, String scanned, int count, String attached) throws IOException {
        if (count > 1) throw new IOException("Connect only one WCH bootloader and scan again.");
        if (count != 1 || selected == null || !selected.equals(scanned) || !selected.equals(attached)) {
            throw new IOException("Bootloader missing or changed. Re-enter ISP mode and scan again.");
        }
    }
}
