package app.dotwave;

import java.io.IOException;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Only firmware hints, never a hardware compatibility verdict. */
final class FirmwarePolicy {
    record Identity(String family, String version) {}
    record Image(String id, String sha256, int bytes) {}

    private static final Pattern SERIAL = Pattern.compile(
            "^BM1144(?:-C)?\\s+fw:\\s*(v?[0-9][0-9a-zA-Z.+_-]{0,31})$", Pattern.CASE_INSENSITIVE);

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

    static Image select(String variant, String digest, String confirm) throws IOException {
        if (!"FLASH".equals(confirm)) throw new IOException("Type FLASH to confirm installation.");
        for (Image image : BuildConfig.FIRMWARE_IMAGES) {
            if (image.id.equals(variant) && image.sha256.equals(digest)) return image;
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
