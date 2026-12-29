package app.dotwave;

import android.os.SystemClock;
import android.view.ViewGroup;
import android.webkit.WebView;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;

import org.junit.Test;
import org.junit.runner.RunWith;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.junit.Assert.*;

/** Exercises the packaged web bundle without a connected badge, prompts or hardware writes. */
@RunWith(AndroidJUnit4.class)
public class EditorTest {
    private String evaluate(ActivityScenario<MainActivity> app, String js) throws Exception {
        CompletableFuture<String> result = new CompletableFuture<>();
        app.onActivity(activity -> {
            ViewGroup content = activity.findViewById(android.R.id.content);
            ViewGroup root = (ViewGroup) content.getChildAt(0);
            ((WebView) root.getChildAt(0)).evaluateJavascript(js, result::complete);
        });
        return result.get(5, TimeUnit.SECONDS);
    }

    private void await(ActivityScenario<MainActivity> app, String condition) throws Exception {
        long end = SystemClock.elapsedRealtime() + 15_000;
        do {
            if ("true".equals(evaluate(app, "!!(" + condition + ")"))) return;
            SystemClock.sleep(100);
        } while (SystemClock.elapsedRealtime() < end);
        fail("Editor check failed: " + condition + " at " + evaluate(app, "location.href"));
    }

    @Test public void bundledEditorAndNativeRoundTrip() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            await(app, "document.querySelector('#root button') && typeof window.dotwaveReceive === 'function'");
            assertEquals("\"https://appassets.androidplatform.net\"", evaluate(app, "location.origin"));
            assertEquals("true", evaluate(app, """
                    (() => {
                      localStorage.setItem('test.dotwave', 'ok')
                      const saved = localStorage.getItem('test.dotwave')
                      localStorage.removeItem('test.dotwave')
                      const original = window.dotwaveReceive
                      window.replies = {}
                      window.dotwaveReceive = r => { window.replies[r.id] = r; original(r) }
                      Dotwave.postMessage(JSON.stringify({id:'platform', op:'info'}))
                      Dotwave.postMessage(JSON.stringify({id:'bad', op:'write', kind:'usb', data:'!!', deviceId:''}))
                      Dotwave.postMessage(JSON.stringify({id:'noJob', op:'cancel', requestId:'missing'}))
                      return saved === 'ok'
                    })()
                    """));
            await(app, "replies.platform?.result?.platform === 'android' && replies.noJob?.result === false");
            await(app, "replies.bad?.error?.includes('base64')");
        }
    }
}
