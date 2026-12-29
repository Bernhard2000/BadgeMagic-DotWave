package app.dotwave;

import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.provider.MediaStore;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.IOException;
import java.util.concurrent.TimeUnit;

/** One temporary image for WebView. Never accept a replacement URI from the camera app. */
final class PhotoCapture implements AutoCloseable {
    private static final int ACCESS = Intent.FLAG_GRANT_READ_URI_PERMISSION
            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private final Context context;
    private final File directory;
    private File image;
    private Uri output;

    PhotoCapture(Context context) {
        this.context = context;
        directory = new File(context.getCacheDir(), "camera");
        // A crash can prevent normal cleanup. Leave a concurrent camera activity alone.
        File[] old = directory.listFiles();
        long cutoff = System.currentTimeMillis() - TimeUnit.DAYS.toMillis(1);
        if (old != null) {
            for (File file : old) {
                if (file.getName().startsWith("capture-") && file.lastModified() < cutoff) file.delete();
            }
        }
    }

    Intent start() throws IOException {
        close();
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Camera cache unavailable.");
        image = File.createTempFile("capture-", ".jpg", directory);
        output = FileProvider.getUriForFile(context, context.getPackageName() + ".camera", image);
        Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                .putExtra(MediaStore.EXTRA_OUTPUT, output)
                .addFlags(ACCESS);
        camera.setClipData(ClipData.newRawUri("Dotwave", output));
        return camera;
    }

    Uri finish(boolean success) {
        Uri result = output;
        if (output != null) context.revokeUriPermission(output, ACCESS);
        output = null;
        if (!success || result == null || image == null || image.length() == 0) {
            close();
            return null;
        }
        // WebView still needs to read this URI. It belongs to this app, so the
        // camera grant can already be revoked. Delete on new capture or exit.
        return result;
    }

    @Override public void close() {
        if (output != null) context.revokeUriPermission(output, ACCESS);
        if (image != null) image.delete();
        output = null;
        image = null;
    }
}
