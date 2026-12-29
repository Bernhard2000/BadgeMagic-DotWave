package app.dotwave;

import android.Manifest;
import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.SystemClock;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.Test;
import org.junit.runner.RunWith;

import java.util.Collections;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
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
