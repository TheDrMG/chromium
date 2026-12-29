package com.menuboard;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;

/** Runs the menu server on a computer, for TVs that only have a web browser. */
public final class Desktop {
    public static void main(String[] args) throws IOException {
        File dir = args.length > 0 ? new File(args[0])
                : new File(System.getProperty("user.home"), "MenuBoard");
        MenuServer server = new MenuServer(dir, new MenuServer.Assets() {
            @Override public InputStream open(String path) {
                return Desktop.class.getResourceAsStream("/web/" + path);
            }
        });
        server.start(8080);
        System.out.println("Menu Board is running. Keep this window open.");
        System.out.println();
        for (String url : server.urls()) {
            System.out.println("  On the TV, open:     " + url + "/tv");
            System.out.println("  On your phone, open: " + url + "/edit");
        }
        System.out.println("  PIN for editing:     " + server.pin());
        System.out.println();
        System.out.println("Your menu is saved in " + dir.getAbsolutePath());
    }
}
