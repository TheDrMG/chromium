package com.menuboard;

import android.app.Application;
import java.io.IOException;
import java.io.InputStream;

/** Keeps one menu server running for as long as the app is alive. */
public final class App extends Application {
    private volatile MenuServer server;
    private volatile String error;

    @Override public void onCreate() {
        super.onCreate();
        // Android does not allow network work on the main thread.
        Thread t = new Thread(new Runnable() {
            @Override public void run() { startServer(); }
        });
        t.start();
        try {
            t.join();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private void startServer() {
        try {
            MenuServer s = new MenuServer(getFilesDir(), new MenuServer.Assets() {
                @Override public InputStream open(String path) {
                    try {
                        return getAssets().open("web/" + path);
                    } catch (IOException e) {
                        return null;
                    }
                }
            });
            s.start(8080);
            server = s;
        } catch (IOException e) {
            error = String.valueOf(e.getMessage());
        }
    }

    MenuServer server() { return server; }

    String error() { return error; }
}
