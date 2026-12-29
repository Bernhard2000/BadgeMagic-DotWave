package app.dotwave;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Collections;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net/";
    private static final String SAVE_DRAFT =
            "window.dispatchEvent(new Event('dotwave-save', {cancelable:true}))";
    private static final int OPEN = 10, CREATE = 11, BLUETOOTH = 12, PHOTO = 13, NOTIFY = 14;
    private WebView editor;
    private Bridge bridge;
    private PhotoCapture photo;
    private ValueCallback<Uri[]> picker;
    private CompletableFuture<Uri> saveDestination;
    private CompletableFuture<Boolean> bluetooth;
    private AlertDialog firmwareConfirmation;
    private boolean visible;
    private volatile boolean installing;

    @Override @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                var safe = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        editor = new WebView(this);
        editor.setBackgroundColor(getColor(R.color.ink));
        root.addView(editor);
        setContentView(root);

        WebSettings settings = editor.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setDomStorageEnabled(true);
        settings.setJavaScriptEnabled(true);
        editor.setWebViewClient(new LocalEditor());
        editor.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        photo = new PhotoCapture(this);
        editor.setWebChromeClient(new FilePicker());
        bridge = new Bridge(this);
        editor.addJavascriptInterface(new Object() {
            @JavascriptInterface public void postMessage(String json) {
                bridge.receive(json);
            }
        }, "Dotwave");
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
        editor.loadUrl(ORIGIN + "index.html");
    }

    private final class LocalEditor extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return true; // loadUrl above is the only permitted top-level navigation.
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            String url = request.getUrl().toString();
            String mime = switch (url) {
                case ORIGIN + "index.html" -> "text/html";
                case ORIGIN + "studio.js" -> "application/javascript";
                case ORIGIN + "studio.css" -> "text/css";
                case ORIGIN + "icon.svg" -> "image/svg+xml";
                default -> null;
            };
            if (mime != null && request.getMethod().equals("GET")
                    && request.isForMainFrame() == mime.equals("text/html")) {
                try {
                    return new WebResourceResponse(mime, "UTF-8", 200, "OK",
                            Collections.singletonMap("Cache-Control", "no-store"),
                            getAssets().open(url.substring(ORIGIN.length())));
                } catch (IOException ignored) {
                    // A missing asset must never turn into a network request.
                }
            }
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
    }

    void reply(String json) {
        runOnUiThread(() -> {
            if (!isDestroyed() && !isFinishing()) {
                editor.evaluateJavascript("window.dotwaveReceive(" + json + ")", null);
            }
        });
    }

    void awake(boolean enabled) {
        runOnUiThread(() -> {
            if (enabled || installing) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }

    // API 26–32 only. API 33+ uses OnBackInvokedDispatcher in onCreate.
    @SuppressLint("GestureBackNavigation")
    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        back();
    }

    boolean isInstalling() {
        return installing;
    }

    CompletableFuture<Boolean> confirmFirmware(FirmwareImage image, String target) {
        CompletableFuture<Boolean> consent = new CompletableFuture<>();
        runOnUiThread(() -> {
            if (!visible || isFinishing() || isDestroyed() || firmwareConfirmation != null || installing) {
                consent.complete(false);
                return;
            }
            AlertDialog dialog = new AlertDialog.Builder(this)
                    .setTitle(R.string.firmware_confirm)
                    .setMessage(getString(R.string.firmware_warning, BuildConfig.FIRMWARE_VERSION, image.id(), target))
                    .setNegativeButton(android.R.string.cancel, null)
                    .setPositiveButton(R.string.firmware_install, (d, which) -> {
                        if (!visible || isFinishing() || isDestroyed() || d != firmwareConfirmation) return;
                        installing = true;
                        awake(true);
                        consent.complete(true);
                    })
                    .setOnDismissListener(d -> {
                        firmwareConfirmation = null;
                        consent.complete(false);
                    }).create();
            firmwareConfirmation = dialog;
            try {
                dialog.show();
            } catch (WindowManager.BadTokenException invalidWindow) {
                firmwareConfirmation = null;
                consent.complete(false);
                return;
            }
            dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setFocusableInTouchMode(true);
            dialog.getButton(AlertDialog.BUTTON_NEGATIVE).requestFocus();
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setFilterTouchesWhenObscured(true);
        });
        return consent;
    }

    void endFirmware() {
        runOnUiThread(() -> {
            installing = false;
            awake(false);
        });
    }

    private void back() {
        if (installing) {
            Toast.makeText(this, R.string.firmware_busy, Toast.LENGTH_SHORT).show();
            return;
        }
        editor.evaluateJavascript("window.dotwaveBack?.() ? 'handled' : (" + SAVE_DRAFT
                + " ? 'saved' : 'unsaved')", result -> {
            if (installing || isDestroyed() || isFinishing() || "\"handled\"".equals(result)) return;
            if ("\"unsaved\"".equals(result)) {
                new AlertDialog.Builder(this)
                        .setTitle(R.string.save_failed)
                        .setMessage(R.string.close_warning)
                        .setNegativeButton(android.R.string.cancel, null)
                        .setPositiveButton(R.string.close_anyway, (dialog, button) -> finish())
                        .show();
                return;
            }
            finish();
        });
    }

    private final class FilePicker extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                    FileChooserParams params) {
            if (installing || firmwareConfirmation != null || picker != null || saveDestination != null) {
                callback.onReceiveValue(null);
                return true;
            }
            picker = callback;
            String[] types = params.getAcceptTypes();
            boolean images = types.length > 0;
            for (String type : types) images &= type.startsWith("image/");
            if (images && params.isCaptureEnabled()) {
                try {
                    startActivityForResult(photo.start(), PHOTO);
                    return true;
                } catch (IOException | RuntimeException unavailable) {
                    photo.close();
                    Toast.makeText(MainActivity.this, R.string.choose_saved_image, Toast.LENGTH_LONG).show();
                }
            }
            Intent open = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(images ? "image/*" : "*/*");
            try {
                startActivityForResult(open, OPEN);
            } catch (RuntimeException unavailable) {
                picker = null;
                callback.onReceiveValue(null);
            }
            return true;
        }
    }

    boolean save(String name, String mime, byte[] bytes)
            throws IOException, InterruptedException, ExecutionException {
        CompletableFuture<Uri> destination = new CompletableFuture<>();
        runOnUiThread(() -> {
            if (picker != null || saveDestination != null || isDestroyed()) {
                destination.completeExceptionally(new IOException("Another file dialog is open."));
                return;
            }
            saveDestination = destination;
            Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(mime).putExtra(Intent.EXTRA_TITLE, name);
            try {
                startActivityForResult(create, CREATE);
            } catch (RuntimeException unavailable) {
                saveDestination = null;
                destination.completeExceptionally(new IOException("No Android document picker found."));
            }
        });
        Uri uri = destination.get();
        if (uri == null) return false;
        try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
            if (out == null) throw new IOException("Cannot open the selected document.");
            out.write(bytes);
        }
        return true;
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        Uri uri = resultCode == RESULT_OK && data != null ? data.getData() : null;
        if (uri != null && !"content".equals(uri.getScheme())) uri = null;
        if ((requestCode == OPEN || requestCode == PHOTO) && picker != null) {
            if (requestCode == PHOTO) {
                uri = photo.finish(resultCode == RESULT_OK);
                if (uri == null && resultCode == RESULT_OK) {
                    Toast.makeText(this, R.string.empty_image, Toast.LENGTH_LONG).show();
                }
            }
            ValueCallback<Uri[]> callback = picker;
            picker = null;
            callback.onReceiveValue(uri == null ? null : new Uri[]{uri});
        } else if (requestCode == CREATE && saveDestination != null) {
            saveDestination.complete(uri);
            saveDestination = null;
        }
    }

    void requireBluetooth() throws IOException, InterruptedException, ExecutionException {
        String[] permissions = Build.VERSION.SDK_INT >= 31
                ? new String[]{Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT}
                : new String[]{Manifest.permission.ACCESS_FINE_LOCATION};
        boolean granted = true;
        for (String permission : permissions) {
            granted &= checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
        }
        if (granted) return;
        CompletableFuture<Boolean> result = new CompletableFuture<>();
        runOnUiThread(() -> {
            if (bluetooth != null || isDestroyed()) {
                result.complete(false);
                return;
            }
            bluetooth = result;
            requestPermissions(permissions, BLUETOOTH);
        });
        try {
            if (!result.get(90, TimeUnit.SECONDS)) {
                String group = Build.VERSION.SDK_INT >= 31 ? "Nearby devices" : "Location";
                throw new IOException("Allow " + group + " permission in Settings to use Bluetooth.");
            }
        } catch (TimeoutException ex) {
            throw new IOException("Bluetooth permission timed out.");
        }
    }

    /** Optional. The show also runs without its notification. */
    void askForNotifications() {
        if (Build.VERSION.SDK_INT < 33
                || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
        runOnUiThread(() -> {
            if (!isDestroyed()) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFY);
        });
    }

    /** Some phones stop background work despite its foreground service. The person decides. */
    @SuppressLint("BatteryLife")
    boolean battery(boolean ask) {
        boolean exempt = getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName());
        if (ask && !exempt) {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                            Uri.parse("package:" + getPackageName())));
                } catch (RuntimeException unavailable) {
                    Toast.makeText(this, R.string.battery_unavailable, Toast.LENGTH_LONG).show();
                }
            });
        }
        return exempt;
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(code, permissions, grants);
        if (code == BLUETOOTH && bluetooth != null) {
            boolean granted = grants.length > 0;
            for (int grant : grants) granted &= grant == PackageManager.PERMISSION_GRANTED;
            bluetooth.complete(granted);
            bluetooth = null;
        }
    }

    @Override protected void onPause() {
        if (!isFinishing()) editor.evaluateJavascript(SAVE_DRAFT, null);
        // A running show still needs its editor for topping up the queue.
        if (ShowService.current() == null) editor.onPause();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        editor.onResume();
    }

    @Override protected void onStart() {
        super.onStart();
        visible = true;
    }

    @Override protected void onStop() {
        visible = false;
        if (firmwareConfirmation != null) firmwareConfirmation.dismiss();
        bridge.stopLive();
        super.onStop();
    }

    @Override protected void onDestroy() {
        if (firmwareConfirmation != null) firmwareConfirmation.dismiss();
        bridge.close();
        if (picker != null) picker.onReceiveValue(null);
        if (saveDestination != null) saveDestination.cancel(false);
        if (bluetooth != null) bluetooth.cancel(false);
        editor.removeJavascriptInterface("Dotwave");
        ((FrameLayout) editor.getParent()).removeView(editor);
        editor.destroy();
        photo.close();
        super.onDestroy();
    }
}
