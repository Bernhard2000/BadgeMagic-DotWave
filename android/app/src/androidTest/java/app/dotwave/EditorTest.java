package app.dotwave;

import android.Manifest;
import android.app.Activity;
import android.app.Instrumentation;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.filters.SdkSuppress;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.UUID;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.junit.Assert.*;

/** Use a disposable phone emulator. No hardware writes or real file selections. */
@RunWith(AndroidJUnit4.class)
public class EditorTest {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private final Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();

    private WebView editor(MainActivity activity) {
        ViewGroup content = activity.findViewById(android.R.id.content);
        ViewGroup root = (ViewGroup) content.getChildAt(0);
        return (WebView) root.getChildAt(0);
    }

    private String evaluate(ActivityScenario<MainActivity> app, String js) throws Exception {
        CompletableFuture<String> result = new CompletableFuture<>();
        app.onActivity(activity -> editor(activity).evaluateJavascript(js, result::complete));
        return result.get(10, TimeUnit.SECONDS);
    }

    private void await(ActivityScenario<MainActivity> app, String condition) throws Exception {
        long end = SystemClock.elapsedRealtime() + 30_000;
        do {
            if ("true".equals(evaluate(app, "!!(" + condition + ")"))) return;
            SystemClock.sleep(100);
        } while (SystemClock.elapsedRealtime() < end);
        fail("Editor check failed: " + condition + " at " + evaluate(app, "location.href"));
    }

    private void ready(ActivityScenario<MainActivity> app) throws Exception {
        await(app, "document.querySelector('#root button') && typeof window.dotwaveReceive === 'function'");
        assertEquals("\"" + ORIGIN + "\"", evaluate(app, "location.origin"));
        evaluate(app, """
                (() => {
                  const original = window.dotwaveReceive
                  window.replies = {}
                  window.dotwaveReceive = r => { window.replies[r.id] = r; original(r) }
                })()
                """);
    }

    private void waitForStartupScan(ActivityScenario<MainActivity> app) throws Exception {
        evaluate(app, "document.querySelector('[aria-label=\"Connect badge\"]').click()");
        await(app, "document.querySelector('dialog[open] [aria-label=\"Scan again\"]:enabled')");
        evaluate(app, "document.querySelector('dialog[open] [aria-label=\"Close\"]').click()");
        await(app, "!document.querySelector('dialog[open]')");
    }

    private void setMessage(ActivityScenario<MainActivity> app, String jsonString) throws Exception {
        evaluate(app, """
                (value => {
                  const area = document.querySelector('#message')
                  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(area, value)
                  area.dispatchEvent(new Event('input', { bubbles:true }))
                })
                """ + "(" + jsonString + ")");
    }

    @Test public void bundledEditorAndNativeRoundTrip() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            ready(app);
            evaluate(app, """
                    Dotwave.postMessage(JSON.stringify({id:'platform', op:'info'}))
                    Dotwave.postMessage(JSON.stringify({id:'noJob', op:'cancel', requestId:'missing'}))
                    Dotwave.postMessage(JSON.stringify({id:'unsupported', op:'openUrl'}))
                    """);
            await(app, "replies.platform?.result?.platform === 'android' && replies.noJob?.result === false");
            await(app, "replies.unsupported?.error");
            waitForStartupScan(app);
            evaluate(app, "Dotwave.postMessage(JSON.stringify({id:'bad', op:'write', kind:'usb', data:'!!', deviceId:''}))");
            await(app, "replies.bad?.error?.includes('base64')");
        }
    }

    @Test public void firmwareStatusWorksWithoutAnInstallerAndRejectsUnconfirmedOrStaleRequests() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            ready(app);
            waitForStartupScan(app);
            evaluate(app, "Dotwave.postMessage(JSON.stringify({id:'inventory', op:'firmwareStatus'}))");
            await(app, "Array.isArray(replies.inventory?.result?.loaders) && Array.isArray(replies.inventory.result.badges)");
            assertEquals(Boolean.toString(BadgeIsp.AVAILABLE), evaluate(app, "replies.inventory.result.available"));
            evaluate(app, "Dotwave.postMessage(JSON.stringify({id:'absent', op:'firmwareProbe', deviceId:'not-attached'}))");
            await(app, "replies.absent?.error");
            evaluate(app, """
                    Dotwave.postMessage(JSON.stringify({id:'unsafe', op:'firmwareFlash',
                      deviceId:'not-attached', variant:'unlisted', sha256:'', confirm:'no'}))
                    """);
            await(app, "replies.unsafe?.error?.includes('FLASH')");
            evaluate(app, "Dotwave.postMessage(JSON.stringify({id:'stale', op:'firmwareBle', deviceId:'unscanned'}))");
            await(app, "replies.stale?.error?.includes('new scan')");
            evaluate(app, "Dotwave.postMessage(JSON.stringify({id:'pin', op:'firmwareBle', deviceId:'unscanned', pin:'1234'}))");
            await(app, "replies.pin?.error?.includes('PIN')");
            assertEquals("\"undefined\"", evaluate(app, "typeof Dotwave.exchange"));
        }
    }

    @Test public void preservesDraftAndOpenDialogAcrossRotationAndDismissesWithBack() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            ready(app);
            await(app, "document.querySelector('textarea#message')");
            String before = evaluate(app, "document.querySelector('#message').value");
            evaluate(app, "window.pageMarker = 'before rotation'");
            setMessage(app, "\"ROTATION CHECK 42\"");
            await(app, "localStorage.getItem('dotwave.v1')?.includes('ROTATION CHECK 42')");
            evaluate(app, "document.querySelector('.send').click()");
            await(app, "document.querySelector('dialog[open]') && window.dotwaveBack");
            app.onActivity(a -> a.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE));
            await(app, "innerWidth > innerHeight");
            assertEquals("true", evaluate(app, "pageMarker === 'before rotation' && !!document.querySelector('dialog[open]')"));
            instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
            await(app, "!document.querySelector('dialog[open]') && document.querySelector('#message')?.value === 'ROTATION CHECK 42'");
            app.onActivity(a -> a.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT));
            await(app, "innerWidth < innerHeight");
            app.recreate();
            ready(app);
            await(app, "document.querySelector('#message')?.value === 'ROTATION CHECK 42' && !window.pageMarker");
            setMessage(app, before);
            await(app, "!localStorage.getItem('dotwave.v1')?.includes('ROTATION CHECK 42')");
        }
    }

    @Test public void pausedLongTextRestoresTheSameLedFrameAfterRecreation() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            ready(app);
            String saved = evaluate(app, "localStorage.getItem('dw.reader')");
            String frame = """
                    (() => {
                      const board = document.querySelector('.reader-display canvas')
                      const {data} = board.getContext('2d').getImageData(0,0,board.width,board.height)
                      const pitch = board.width / 44
                      let pixels = ''
                      for (let y = 0; y < 11; y++) for (let x = 0; x < 44; x++) {
                        const i = ((y + .5) * pitch * board.width + (x + .5) * pitch) * 4
                        pixels += data[i] > 170 ? '1' : '0'
                      }
                      return pixels
                    })()
                    """;
            try {
                evaluate(app, "localStorage.removeItem('dw.reader')");
                activate(app, "button", "Long text");
                activate(app, ".reader button", "Try a sample");
                await(app, "document.querySelector('.reader-stats')?.innerText.match(/[2-9] sections/)");
                evaluate(app, "document.querySelector('[aria-label=\"Next section\"]').click()");
                await(app, "document.querySelector('[aria-label=\"Section number\"]')?.value === '2'");
                evaluate(app, """
                        (() => {
                          const pos = document.querySelector('.reader-scrub input')
                          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(pos, '1400')
                          pos.dispatchEvent(new Event('input',{bubbles:true}))
                        })()
                        """);
                activate(app, ".reader footer button", "Play preview");
                await(app, "document.querySelector('.reader-running progress')?.value > .24");
                activate(app, ".reader footer button", "Pause");
                await(app, "document.querySelector('.reader-running')?.innerText.includes('Paused')");
                String pixels = evaluate(app, frame);
                assertTrue(pixels.contains("1"));
                app.recreate();
                ready(app);
                activate(app, "button", "Long text");
                await(app, "document.querySelector('[aria-label=\"Section number\"]')?.value === '2'");
                await(app, "Number(document.querySelector('.reader-scrub input')?.value) > 1400");
                assertEquals(pixels, evaluate(app, frame));
            } finally {
                evaluate(app, "document.querySelector('.reader [aria-label=\"Close\"]')?.click()");
                await(app, "!document.querySelector('.reader')");
                evaluate(app, "null".equals(saved) ? "localStorage.removeItem('dw.reader')"
                        : "localStorage.setItem('dw.reader'," + saved + ")");
            }
        }
    }

    @Test public void savesBeforeLeavingAndKeepsNamedCopiesSeparate() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            ready(app);
            await(app, "document.querySelector('#message')");
            String before = evaluate(app, "document.querySelector('#message').value");
            setMessage(app, "\"NAMED COPY 42\"");
            evaluate(app, "document.querySelector('[aria-label=\"Project menu\"]').click()");
            activate(app, "[data-popup] button", "Saved projects");
            String name = "Test-" + UUID.randomUUID();
            activate(app, ".store-copy button", "Save");
            await(app, "document.querySelector('dialog[open] form input')");
            evaluate(app, """
                    (() => {
                      const input = document.querySelector('dialog[open] form input')
                      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'COPY_NAME')
                      input.dispatchEvent(new Event('input',{bubbles:true}))
                    })()
                    """.replace("COPY_NAME", name));
            activate(app, "dialog[open] form button", "Save");
            String open = "document.querySelector('[aria-label=\"Open " + name + "\"]')";
            await(app, open);
            evaluate(app, "document.querySelector('dialog[open] [aria-label=\"Close\"]').click()");
            await(app, "!document.querySelector('dialog[open]')");
            // A different document must be restored by autosave after onPause.
            evaluate(app, "window.addEventListener('dotwave-save', () => localStorage.setItem('test.flush','ok'))");
            setMessage(app, "\"CURRENT DRAFT 42\"");
            app.recreate();
            ready(app);
            await(app, "localStorage.getItem('test.flush') === 'ok'");
            evaluate(app, "localStorage.removeItem('test.flush')");
            await(app, "document.querySelector('#message')?.value === 'CURRENT DRAFT 42'");
            evaluate(app, "document.querySelector('[aria-label=\"Project menu\"]').click()");
            activate(app, "[data-popup] button", "Saved projects");
            await(app, open);
            evaluate(app, open + ".click()");
            await(app, "document.querySelector('#message')?.value === 'NAMED COPY 42'");
            evaluate(app, "document.querySelector('[aria-label=\"Undo\"]').click()");
            await(app, "document.querySelector('#message')?.value === 'CURRENT DRAFT 42'");
            setMessage(app, before);
            evaluate(app, "document.querySelector('[aria-label=\"Project menu\"]').click()");
            activate(app, "[data-popup] button", "Saved projects");
            await(app, open);
            evaluate(app, "document.querySelector('[aria-label=\"More for " + name + "\"]').click()");
            activate(app, "[data-popup] button", "Move to trash");
            await(app, "!document.querySelector('.project-list')?.innerText.includes('" + name + "')");
            await(app, "!localStorage.getItem('dotwave.v1')?.includes('CURRENT DRAFT 42')");
        }
    }

    @Test public void backDismissesTheMenuAndNestedPreviewControlsInOrder() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            ready(app);
            evaluate(app, "document.querySelector('[aria-label=\"Project menu\"]').click()");
            await(app, "document.querySelector('[data-popup]') && window.dotwaveBack");
            instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
            await(app, "!document.querySelector('[data-popup]') && document.activeElement?.matches('[aria-label=\"Project menu\"]')");
            evaluate(app, "document.querySelector('[aria-label=\"Full screen\"]').click()");
            await(app, "document.querySelector('.stage.expanded')");
            evaluate(app, "document.querySelector('[aria-label=\"Preview color\"]').click()");
            await(app, "document.querySelector('.palette-pop')");
            instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
            await(app, "!document.querySelector('.palette-pop') && document.querySelector('.stage.expanded')");
            instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
            await(app, "!document.querySelector('.stage.expanded') && document.querySelector('[aria-label=\"Full screen\"]')");
        }
    }

    @Test public void cancelledSaveUsesSystemDocumentPickerAndSettlesBridge() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            ready(app);
            waitForStartupScan(app);
            CompletableFuture<Intent> opened = new CompletableFuture<>();
            Instrumentation.ActivityMonitor monitor = new Instrumentation.ActivityMonitor() {
                @Override public Instrumentation.ActivityResult onStartActivity(Intent intent) {
                    if (!Intent.ACTION_CREATE_DOCUMENT.equals(intent.getAction())) return null;
                    opened.complete(intent);
                    return new Instrumentation.ActivityResult(Activity.RESULT_CANCELED, null);
                }
            };
            instrumentation.addMonitor(monitor);
            try {
                evaluate(app, """
                        Dotwave.postMessage(JSON.stringify({id:'save', op:'save', mime:'application/json',
                          name:'example.dotwave.json', data:btoa('{}')}))
                        """);
                Intent intent = opened.get(10, TimeUnit.SECONDS);
                assertEquals("application/json", intent.getType());
                assertEquals("example.dotwave.json", intent.getStringExtra(Intent.EXTRA_TITLE));
                assertTrue(intent.hasCategory(Intent.CATEGORY_OPENABLE));
                await(app, "replies.save?.result === false");
            } finally {
                instrumentation.removeMonitor(monitor);
            }
        }
    }

    // Use a trusted key press so Chromium allows the HTML file input to open its picker.
    private void activate(ActivityScenario<MainActivity> app, String buttons, String caption) throws Exception {
        app.onActivity(a -> editor(a).requestFocus());
        String lookup = "Array.from(document.querySelectorAll(" + JSONObject.quote(buttons)
                + ")).find(b => b.textContent.trim().startsWith(" + JSONObject.quote(caption) + "))";
        await(app, lookup + "?.disabled === false");
        evaluate(app, lookup + ".focus()");
        evaluate(app, "window.keySeen = false;"
                + "window.addEventListener('keydown', () => { window.keySeen = true }, { once: true, capture: true })");
        // The keyboard app may still hold on to a text field left just now and swallow the key press.
        for (int i = 0; i < 10; i++) {
            instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_ENTER);
            for (int wait = 0; wait < 10; wait++) {
                if ("true".equals(evaluate(app, "window.keySeen"))) return;
                SystemClock.sleep(50);
            }
        }
        fail("The editor never received Enter for " + caption);
    }

    /** Substitute only the user's picker decision. The app writes and reads a real private content URI. */
    private final class TestDocument extends Instrumentation.ActivityMonitor implements AutoCloseable {
        private final ContentResolver resolver = instrumentation.getTargetContext().getContentResolver();
        private final Uri uri;
        final CompletableFuture<Intent> create = new CompletableFuture<>();
        final CompletableFuture<Intent> open = new CompletableFuture<>();

        @android.annotation.TargetApi(29)
        TestDocument(String mime, String extension) {
            ContentValues row = new ContentValues();
            row.put(MediaStore.MediaColumns.DISPLAY_NAME, "dotwave-test-" + UUID.randomUUID() + extension);
            row.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            row.put(MediaStore.MediaColumns.IS_PENDING, 1);
            uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, row);
            assertNotNull(uri);
            instrumentation.addMonitor(this);
        }

        @Override public Instrumentation.ActivityResult onStartActivity(Intent intent) {
            if (Intent.ACTION_CREATE_DOCUMENT.equals(intent.getAction())) create.complete(intent);
            else if (Intent.ACTION_OPEN_DOCUMENT.equals(intent.getAction())) open.complete(intent);
            else return null;
            return new Instrumentation.ActivityResult(Activity.RESULT_OK, new Intent().setData(uri));
        }

        JSONObject project() throws Exception {
            try (BufferedReader in = new BufferedReader(new InputStreamReader(
                    resolver.openInputStream(uri), StandardCharsets.UTF_8))) {
                return new JSONObject(in.readLine());
            }
        }

        @Override public void close() {
            instrumentation.removeMonitor(this);
            assertEquals(1, resolver.delete(uri, null, null));
        }
    }

    @Test @SdkSuppress(minSdkVersion = 29)
    public void projectRoundTripsThroughNativeSaveAndWebViewFileInput() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class);
             TestDocument file = new TestDocument("application/json", ".dotwave.json")) {
            ready(app);
            waitForStartupScan(app);
            String before = evaluate(app, "document.querySelector('#message').value");
            setMessage(app, "\"FILE CHECK 42\"");
            await(app, "localStorage.getItem('dotwave.v1')?.includes('FILE CHECK 42')");
            evaluate(app, "document.querySelector('[aria-label=\"Project menu\"]').click()");
            activate(app, "[data-popup] button", "Export project");
            Intent create = file.create.get(10, TimeUnit.SECONDS);
            assertEquals("application/json", create.getType());
            assertTrue(create.getStringExtra(Intent.EXTRA_TITLE).endsWith(".dotwave.json"));
            await(app, "document.querySelector('.toast')?.textContent.includes('Saved')");
            JSONObject project = file.project();
            assertEquals("dotwave", project.getString("format"));
            assertEquals("FILE CHECK 42", project.getJSONArray("messages").getJSONObject(0)
                    .getJSONObject("content").getString("text"));

            setMessage(app, "\"DIFFERENT DRAFT\"");
            await(app, "localStorage.getItem('dotwave.v1')?.includes('DIFFERENT DRAFT')");
            evaluate(app, "document.querySelector('[aria-label=\"Project menu\"]').click()");
            activate(app, "[data-popup] button", "Open file");
            assertTrue(file.open.get(10, TimeUnit.SECONDS).hasCategory(Intent.CATEGORY_OPENABLE));
            await(app, "document.querySelector('#message')?.value === 'FILE CHECK 42'");
            await(app, "localStorage.getItem('dotwave.v1')?.includes('FILE CHECK 42')");
            setMessage(app, before);
            await(app, "!localStorage.getItem('dotwave.v1')?.includes('FILE CHECK 42')");
        }
    }

    @Test @SdkSuppress(minSdkVersion = 29)
    public void scansGeneratedCodeAndReopensThePngOffline() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class);
             TestDocument file = new TestDocument("image/png", ".png")) {
            ready(app);
            waitForStartupScan(app);
            activate(app, ".side-actions button", "QR codes");
            await(app, "document.querySelector('.code-status.verified')?.textContent.includes('Digital scan matches')");
            assertEquals("\"HELLO\"", evaluate(app, "document.querySelector('#code-text').value"));
            activate(app, "dialog footer button", "Save PNG");
            assertEquals("image/png", file.create.get(10, TimeUnit.SECONDS).getType());
            await(app, "document.querySelector('.toast')?.textContent.includes('Saved')");
            activate(app, ".code-tabs button", "Read photo");
            activate(app, ".code-welcome button", "Choose photo");
            assertEquals("image/*", file.open.get(10, TimeUnit.SECONDS).getType());
            await(app, "document.querySelector('[aria-label=\"Decoded text\"]')?.value === 'HELLO'");
        }
    }

    @Test public void cameraUsesPrivateJpegForQrAndArtworkAndHandlesCancellation() throws Exception {
        var target = instrumentation.getTargetContext();
        ContentResolver resolver = target.getContentResolver();
        assertEquals(PackageManager.PERMISSION_DENIED, target.checkSelfPermission(Manifest.permission.CAMERA));
        LinkedBlockingQueue<Intent> captures = new LinkedBlockingQueue<>();
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            ready(app);
            waitForStartupScan(app);
            activate(app, ".side-actions button", "QR codes");
            await(app, "document.querySelector('.code-status.verified')");
            String encoded = evaluate(app,
                    "document.querySelector('.code-proof canvas').toDataURL('image/jpeg',0.98).split(',')[1]");
            byte[] jpeg = Base64.decode(encoded.substring(1, encoded.length() - 1), Base64.DEFAULT);
            Instrumentation.ActivityMonitor camera = new Instrumentation.ActivityMonitor() {
                private int count;

                @Override public Instrumentation.ActivityResult onStartActivity(Intent intent) {
                    if (Intent.ACTION_OPEN_DOCUMENT.equals(intent.getAction())) {
                        captures.add(intent);
                        return new Instrumentation.ActivityResult(Activity.RESULT_CANCELED, null);
                    }
                    if (!MediaStore.ACTION_IMAGE_CAPTURE.equals(intent.getAction())) return null;
                    captures.add(intent);
                    if (++count == 2) return new Instrumentation.ActivityResult(Activity.RESULT_CANCELED, null);
                    Uri output = intent.getClipData().getItemAt(0).getUri();
                    try (OutputStream out = resolver.openOutputStream(output)) {
                        assertNotNull(out);
                        out.write(jpeg);
                    } catch (Exception ex) {
                        throw new AssertionError(ex);
                    }
                    // The output URI supplied by Dotwave must take precedence over this result.
                    Intent unexpected = new Intent().setData(Uri.parse("content://invalid.example/ignored"));
                    return new Instrumentation.ActivityResult(Activity.RESULT_OK, unexpected);
                }
            };
            instrumentation.addMonitor(camera);
            try {
                activate(app, ".code-tabs button", "Read photo");
                activate(app, ".code-welcome button", "Take photo");
                Intent capture = captures.poll(10, TimeUnit.SECONDS);
                assertNotNull(capture);
                assertEquals(MediaStore.ACTION_IMAGE_CAPTURE, capture.getAction());
                assertNotEquals(0, capture.getFlags() & Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                Uri output = capture.getClipData().getItemAt(0).getUri();
                assertEquals("app.dotwave.camera", output.getAuthority());
                assertEquals(output, capture.getExtras().get(MediaStore.EXTRA_OUTPUT));
                await(app, "document.querySelector('[aria-label=\"Decoded text\"]')?.value === 'HELLO'");
                activate(app, "[aria-label='Retake photo']", "");
                assertNotNull(captures.poll(10, TimeUnit.SECONDS));
                await(app, "document.querySelector('[aria-label=\"Decoded text\"]')?.value === 'HELLO'");
                instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
                await(app, "!document.querySelector('dialog[open]')");
                activate(app, ".tab-art", "Clipart");
                activate(app, "[aria-label='Photograph artwork']", "");
                assertNotNull(captures.poll(10, TimeUnit.SECONDS));
                await(app, "document.querySelector('.media-dialog[open]')?.innerText.includes('Import image')");
            } finally {
                instrumentation.removeMonitor(camera);
            }
        }
    }

    private record Request(String url, boolean main, String method) implements WebResourceRequest {
        @Override public Uri getUrl() { return Uri.parse(url); }
        @Override public boolean isForMainFrame() { return main; }
        @Override public boolean isRedirect() { return false; }
        @Override public boolean hasGesture() { return true; }
        @Override public String getMethod() { return method; }
        @Override public Map<String, String> getRequestHeaders() { return Collections.emptyMap(); }
    }

    @Test public void keepsPrivilegedPageOfflineAndRejectsOtherDocuments() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            ready(app);
            app.onActivity(activity -> {
                WebView view = editor(activity);
                WebSettings settings = view.getSettings();
                assertEquals(PackageManager.PERMISSION_DENIED, activity.checkSelfPermission(Manifest.permission.INTERNET));
                assertTrue(settings.getBlockNetworkLoads());
                assertFalse(settings.getAllowFileAccess());
                assertFalse(settings.getAllowContentAccess());
                for (Request request : new Request[]{
                        new Request("https://example.invalid/", true, "GET"),
                        new Request("file:///android_asset/index.html", true, "GET"),
                        new Request("content://example.invalid/test", true, "GET"),
                        new Request(ORIGIN + "/index.html", false, "GET"),
                        new Request(ORIGIN + "/studio.js", true, "GET"),
                        new Request(ORIGIN + "/index.html", true, "POST"),
                        new Request(ORIGIN + "/unknown.js", false, "GET")}) {
                    assertTrue(view.getWebViewClient().shouldOverrideUrlLoading(view, request));
                    assertEquals(404, view.getWebViewClient().shouldInterceptRequest(view, request).getStatusCode());
                }
            });
        }
    }
}
