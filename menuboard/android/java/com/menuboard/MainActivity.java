package com.menuboard;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;

/** Shows the TV display full screen and keeps the screen awake. */
public final class MainActivity extends Activity {
    private WebView web;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        App app = (App) getApplication();
        if (app.server() == null) {
            TextView t = new TextView(this);
            t.setText("Menu Board could not start: " + app.error()
                    + "\n\nRestart the TV and open the app again.");
            t.setTextSize(24);
            t.setPadding(80, 80, 80, 80);
            setContentView(t);
            return;
        }
        final String url = "http://127.0.0.1:" + app.server().port() + "/tv";
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        web.getSettings().setJavaScriptEnabled(true);
        web.setFocusable(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onReceivedError(final WebView v, WebResourceRequest r, WebResourceError e) {
                if (!r.isForMainFrame()) return;
                v.postDelayed(new Runnable() {
                    @Override public void run() { v.loadUrl(url); }
                }, 2000);
            }

            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                // The TV ran low on memory. Start the screen again instead of closing.
                recreate();
                return true;
            }
        });
        setContentView(web);
        web.requestFocus();
        web.loadUrl(url);
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    @Override protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
