package com.menuboard;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.Charset;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * Small web server that stores the menu and serves the TV display and the
 * phone editor. Plain Java with no dependencies, so the same class runs inside
 * the Android TV app and on a computer. The menu itself is opaque text here;
 * only the web pages know its structure.
 */
public final class MenuServer {
    /** Where the bundled web pages come from. Returns null when missing. */
    public interface Assets {
        InputStream open(String path) throws IOException;
    }

    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final int MAX_HEADER = 16 * 1024;
    private static final int MAX_MENU = 2 * 1024 * 1024;
    private static final int MAX_IMAGE = 12 * 1024 * 1024;
    private static final int MAX_FAILS = 5;
    private static final long LOCK_MS = 60 * 1000;
    private static final long ORPHAN_MS = 24L * 60 * 60 * 1000;

    private final File dir;
    private final File images;
    private final Assets assets;
    private final SecureRandom random = new SecureRandom();
    private final Map<String, long[]> fails = new HashMap<String, long[]>();
    private final ThreadPoolExecutor pool = new ThreadPoolExecutor(
            2, 32, 30, TimeUnit.SECONDS, new SynchronousQueue<Runnable>());

    private ServerSocket socket;
    private String pin;
    private long rev;
    private String menu;

    public MenuServer(File dir, Assets assets) throws IOException {
        this.dir = dir;
        this.assets = assets;
        this.images = new File(dir, "images");
        if (!images.isDirectory() && !images.mkdirs()) {
            throw new IOException("Cannot create " + images);
        }
        load();
    }

    private void load() throws IOException {
        File pinFile = new File(dir, "pin.txt");
        if (pinFile.isFile()) pin = new String(readFile(pinFile), UTF8).trim();
        if (pin == null || !pin.matches("[0-9]{4,12}")) {
            pin = String.format(Locale.US, "%06d", random.nextInt(1000000));
            writeFile(pinFile, pin.getBytes(UTF8));
        }
        // First line is the revision number, the rest is the menu JSON.
        File menuFile = new File(dir, "menu.json");
        if (menuFile.isFile()) {
            String text = new String(readFile(menuFile), UTF8);
            int nl = text.indexOf('\n');
            if (nl > 0) {
                try {
                    rev = Long.parseLong(text.substring(0, nl));
                    menu = text.substring(nl + 1);
                    return;
                } catch (NumberFormatException e) {
                    // Damaged file: keep a copy and fall back to the example menu.
                    menuFile.renameTo(new File(dir, "menu-damaged.json"));
                }
            }
        }
        rev = 1;
        InputStream in = assets.open("example-menu.json");
        if (in == null) throw new IOException("example-menu.json is missing");
        menu = new String(readAll(in), UTF8);
    }

    /** Binds the first free port at or after firstPort and starts serving. */
    public void start(int firstPort) throws IOException {
        IOException last = null;
        for (int port = firstPort; port < firstPort + 10 && socket == null; port++) {
            try {
                socket = new ServerSocket(port);
            } catch (IOException e) {
                last = e;
            }
        }
        if (socket == null) throw last;
        Thread t = new Thread(new Runnable() {
            @Override public void run() { acceptLoop(); }
        }, "menu-server");
        t.start();
    }

    public int port() { return socket.getLocalPort(); }

    public synchronized String pin() { return pin; }

    /** Addresses that other devices on the same network can use. */
    public List<String> urls() {
        List<String> out = new ArrayList<String>();
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback() || ni.isPointToPoint()) continue;
                String name = ni.getName();
                if (name.startsWith("docker") || name.startsWith("veth") || name.startsWith("br-")) continue;
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (a instanceof Inet4Address && !a.isLinkLocalAddress()) {
                        out.add("http://" + a.getHostAddress() + ":" + port());
                    }
                }
            }
        } catch (IOException e) {
            // No network right now; the TV page asks again.
        }
        return out;
    }

    private void acceptLoop() {
        while (!socket.isClosed()) {
            final Socket s;
            try {
                s = socket.accept();
            } catch (IOException e) {
                try { Thread.sleep(200); } catch (InterruptedException ie) { return; }
                continue;
            }
            try {
                pool.execute(new Runnable() {
                    @Override public void run() { serve(s); }
                });
            } catch (RejectedExecutionException e) {
                close(s);
            }
        }
    }

    private static final class Request {
        String method, path, query = "", ip;
        boolean local;
        final Map<String, String> headers = new HashMap<String, String>();
        InputStream in;
        OutputStream out;

        String header(String name) { return headers.get(name); }
    }

    private static final class HttpError extends IOException {
        final int code;
        HttpError(int code, String message) { super(message); this.code = code; }
    }

    private void serve(Socket s) {
        try {
            s.setSoTimeout(15000);
            Request r = new Request();
            r.in = new BufferedInputStream(s.getInputStream());
            r.out = s.getOutputStream();
            r.ip = s.getInetAddress().getHostAddress();
            try {
                if (!readHead(r)) return;
                String host = r.header("host");
                // Checking the name too stops a web page from posing as this device.
                r.local = s.getInetAddress().isLoopbackAddress() && host != null
                        && host.matches("(127\\.0\\.0\\.1|localhost)(:[0-9]+)?");
                route(r);
            } catch (HttpError e) {
                send(r, e.code, "text/plain; charset=utf-8", e.getMessage().getBytes(UTF8), false);
                // Let the client finish sending so it sees the reply, not a reset.
                s.shutdownOutput();
                s.setSoTimeout(1000);
                byte[] skip = new byte[8192];
                for (int i = 0; i < 4096 && r.in.read(skip) >= 0; i++) { }
            }
        } catch (IOException e) {
            // The other side went away.
        } finally {
            close(s);
        }
    }

    private static boolean readHead(Request r) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int c, newlines = 0;
        while (newlines < 2) {
            c = r.in.read();
            if (c < 0) return false;
            if (buf.size() >= MAX_HEADER) throw new HttpError(431, "Request too large");
            buf.write(c);
            if (c == '\n') newlines++;
            else if (c != '\r') newlines = 0;
        }
        String[] lines = new String(buf.toByteArray(), UTF8).split("\r?\n");
        String[] first = lines.length == 0 ? new String[0] : lines[0].split(" ");
        if (first.length != 3) throw new HttpError(400, "Bad request");
        r.method = first[0];
        int q = first[1].indexOf('?');
        r.path = q < 0 ? first[1] : first[1].substring(0, q);
        if (q >= 0) r.query = first[1].substring(q + 1);
        for (int i = 1; i < lines.length; i++) {
            int colon = lines[i].indexOf(':');
            if (colon > 0) {
                r.headers.put(lines[i].substring(0, colon).trim().toLowerCase(Locale.US),
                        lines[i].substring(colon + 1).trim());
            }
        }
        return true;
    }

    private void route(Request r) throws IOException {
        String key = r.method + " " + r.path;
        if (key.equals("GET /api/state")) {
            String body;
            synchronized (this) {
                body = r.query.equals("rev=" + rev) ? null
                        : "{\"rev\":" + rev + ",\"menu\":" + menu + "}";
            }
            if (body == null) send(r, 204, null, new byte[0], false);
            else sendJson(r, body);
        } else if (key.equals("GET /api/info")) {
            sendJson(r, info(r.local));
        } else if (key.equals("POST /api/login")) {
            requirePin(r);
            File claimed = new File(dir, "claimed");
            if (!claimed.exists()) writeFile(claimed, new byte[0]);
            sendJson(r, "{\"ok\":true}");
        } else if (key.equals("PUT /api/state")) {
            requirePin(r);
            saveMenu(r);
        } else if (key.equals("POST /api/images")) {
            requirePin(r);
            saveImage(r);
        } else if (key.equals("PUT /api/pin")) {
            requirePin(r);
            String next = new String(readBody(r, 64), UTF8).trim();
            if (!next.matches("[0-9]{4,12}")) throw new HttpError(400, "Use 4 to 12 digits");
            synchronized (this) {
                writeFile(new File(dir, "pin.txt"), next.getBytes(UTF8));
                pin = next;
            }
            sendJson(r, "{\"ok\":true}");
        } else if (!r.method.equals("GET")) {
            throw new HttpError(405, "Not supported");
        } else if (r.path.startsWith("/images/")) {
            String name = r.path.substring(8);
            File f = new File(images, name);
            if (!name.matches("[a-f0-9]{24}\\.(jpg|png|webp)") || !f.isFile()) {
                throw new HttpError(404, "Not found");
            }
            send(r, 200, type(name), readFile(f), true);
        } else {
            servePage(r);
        }
    }

    private void servePage(Request r) throws IOException {
        String p = r.path.substring(1);
        if (p.isEmpty()) p = "index.html";
        if (p.equals("tv") || p.equals("edit")) p += ".html";
        InputStream in = null;
        if (p.matches("(fonts/)?[A-Za-z0-9-]+\\.[a-z0-9]+")) in = assets.open(p);
        if (in == null) throw new HttpError(404, "Not found");
        send(r, 200, type(p), readAll(in), p.startsWith("fonts/"));
    }

    private String info(boolean local) {
        StringBuilder b = new StringBuilder("{\"claimed\":");
        b.append(new File(dir, "claimed").exists()).append(",\"urls\":[");
        String sep = "";
        for (String u : urls()) {
            b.append(sep).append('"').append(u).append('"');
            sep = ",";
        }
        b.append(']');
        // Only the screen this runs on may show the PIN.
        if (local) b.append(",\"pin\":\"").append(pin()).append('"');
        return b.append('}').toString();
    }

    private void requirePin(Request r) throws IOException {
        synchronized (this) {
            long now = System.currentTimeMillis();
            long[] f = fails.get(r.ip);
            if (f != null && now - f[1] > LOCK_MS) {
                fails.remove(r.ip);
                f = null;
            }
            if (f != null && f[0] >= MAX_FAILS) {
                throw new HttpError(429, "Too many wrong PINs. Wait a minute and try again.");
            }
            String given = r.header("x-pin");
            if (given != null && given.equals(pin)) {
                fails.remove(r.ip);
                return;
            }
            if (f == null) {
                if (fails.size() > 1000) fails.clear();
                f = new long[2];
                fails.put(r.ip, f);
            }
            f[0]++;
            f[1] = now;
        }
        throw new HttpError(401, "Wrong PIN");
    }

    private void saveMenu(Request r) throws IOException {
        String body = new String(readBody(r, MAX_MENU), UTF8).trim();
        if (!body.startsWith("{") || !body.endsWith("}")) throw new HttpError(400, "Bad menu");
        long now;
        synchronized (this) {
            if (!r.query.equals("rev=" + rev)) {
                throw new HttpError(409, "The menu was changed on another device");
            }
            writeFile(new File(dir, "menu.json"), ((rev + 1) + "\n" + body).getBytes(UTF8));
            menu = body;
            now = ++rev;
            removeOrphans();
        }
        sendJson(r, "{\"rev\":" + now + "}");
    }

    /** Deletes pictures the menu no longer uses, once they are a day old. */
    private void removeOrphans() {
        File[] files = images.listFiles();
        if (files == null) return;
        long cutoff = System.currentTimeMillis() - ORPHAN_MS;
        for (File f : files) {
            if (!menu.contains(f.getName()) && f.lastModified() < cutoff) f.delete();
        }
    }

    private void saveImage(Request r) throws IOException {
        byte[] b = readBody(r, MAX_IMAGE);
        String ext = imageType(b);
        if (ext == null) throw new HttpError(415, "That file is not a picture this app can use");
        byte[] id = new byte[12];
        random.nextBytes(id);
        StringBuilder name = new StringBuilder();
        for (byte x : id) name.append(String.format(Locale.US, "%02x", x & 0xff));
        name.append('.').append(ext);
        writeFile(new File(images, name.toString()), b);
        sendJson(r, "{\"image\":\"" + name + "\"}");
    }

    private static String imageType(byte[] b) {
        if (b.length < 12) return null;
        if ((b[0] & 0xff) == 0xff && (b[1] & 0xff) == 0xd8) return "jpg";
        if ((b[0] & 0xff) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return "png";
        if (b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'E') return "webp";
        return null;
    }

    private static byte[] readBody(Request r, int max) throws IOException {
        int len;
        try {
            len = Integer.parseInt(String.valueOf(r.header("content-length")));
        } catch (NumberFormatException e) {
            throw new HttpError(411, "Missing length");
        }
        if (len < 0) throw new HttpError(400, "Bad length");
        if (len > max) throw new HttpError(413, "That file is too big");
        if ("100-continue".equalsIgnoreCase(r.header("expect"))) {
            r.out.write("HTTP/1.1 100 Continue\r\n\r\n".getBytes(UTF8));
        }
        byte[] b = new byte[len];
        for (int off = 0; off < len; ) {
            int n = r.in.read(b, off, len - off);
            if (n < 0) throw new IOException("Upload was cut off");
            off += n;
        }
        return b;
    }

    private static void sendJson(Request r, String json) throws IOException {
        send(r, 200, "application/json; charset=utf-8", json.getBytes(UTF8), false);
    }

    private static void send(Request r, int code, String type, byte[] body, boolean cache)
            throws IOException {
        StringBuilder h = new StringBuilder("HTTP/1.1 ").append(code).append(" Status\r\n");
        if (type != null) h.append("Content-Type: ").append(type).append("\r\n");
        if (code != 204) h.append("Content-Length: ").append(body.length).append("\r\n");
        h.append("Cache-Control: ").append(cache ? "public, max-age=31536000, immutable" : "no-store");
        h.append("\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n");
        r.out.write(h.toString().getBytes(UTF8));
        r.out.write(body);
        r.out.flush();
    }

    private static String type(String name) {
        String ext = name.substring(name.lastIndexOf('.') + 1);
        if (ext.equals("html")) return "text/html; charset=utf-8";
        if (ext.equals("js")) return "text/javascript; charset=utf-8";
        if (ext.equals("css")) return "text/css; charset=utf-8";
        if (ext.equals("json")) return "application/json; charset=utf-8";
        if (ext.equals("woff2")) return "font/woff2";
        if (ext.equals("jpg")) return "image/jpeg";
        if (ext.equals("png")) return "image/png";
        if (ext.equals("webp")) return "image/webp";
        return "application/octet-stream";
    }

    private static byte[] readFile(File f) throws IOException {
        return readAll(new FileInputStream(f));
    }

    private static byte[] readAll(InputStream in) throws IOException {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            for (int n; (n = in.read(b)) >= 0; ) out.write(b, 0, n);
            return out.toByteArray();
        } finally {
            in.close();
        }
    }

    /** Writes beside the target then renames, so losing power never leaves half a file. */
    private static void writeFile(File f, byte[] data) throws IOException {
        File tmp = File.createTempFile("save", ".tmp", f.getParentFile());
        FileOutputStream out = new FileOutputStream(tmp);
        try {
            out.write(data);
            out.getFD().sync();
        } finally {
            out.close();
        }
        // Windows will not rename over an existing file.
        if (!tmp.renameTo(f) && !(f.delete() && tmp.renameTo(f))) {
            tmp.delete();
            throw new IOException("Cannot save " + f);
        }
    }

    private static void close(Socket s) {
        try { s.close(); } catch (IOException e) { /* already closed */ }
    }
}
