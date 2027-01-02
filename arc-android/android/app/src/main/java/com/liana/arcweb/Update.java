package com.liana.arcweb;

import android.content.SharedPreferences;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.JavascriptInterface;
import com.getcapacitor.Bridge;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Iterator;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONObject;

/**
 * Keeps the installed app the same as the website. update.json on the site lists every file with its checksum.
 * A newer version is downloaded completely and checked before it is used; if it does not start, the version inside
 * the APK comes back. Java changes cannot travel this way: then the page is told that a new APK is needed.
 */
class Update {
    private static final String WV = com.getcapacitor.plugin.WebView.WEBVIEW_PREFS_NAME, PATH = com.getcapacitor.plugin.WebView.CAP_SERVER_PATH;
    private static final long WATCH = 15000;
    private final Context ctx;
    private final Bridge bridge;
    private final String site;
    private final SharedPreferences prefs, web;
    private final File root;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable watch = this::failed;
    private volatile boolean busy, closed;
    private String ready;                            // downloaded and checked, waiting to be shown

    Update(Context c, Bridge b) {
        ctx = c.getApplicationContext(); bridge = b; site = ctx.getString(R.string.arc_site);
        prefs = ctx.getSharedPreferences("arc-update", Context.MODE_PRIVATE);
        web = ctx.getSharedPreferences(WV, Context.MODE_PRIVATE);
        root = new File(ctx.getFilesDir(), "arc-web");
        if (!current().isEmpty()) main.postDelayed(watch, WATCH);
        else tidy("");
    }

    private String current() {
        String p = web.getString(PATH, "");
        return p == null || p.isEmpty() || !new File(p, "index.html").exists() ? "" : p;
    }

    /** The page calls this when it has started completely. */
    @JavascriptInterface
    public void started() { main.removeCallbacks(watch); tidy(current()); }

    private void failed() {
        String p = current();
        if (closed || p.isEmpty()) return;
        Log.e("ArcUpdate", "did not start, going back: " + p);
        prefs.edit().putString("bad", new File(p).getName()).apply();
        web.edit().putString(PATH, "").commit();
        bridge.setServerAssetPath(Bridge.DEFAULT_WEB_ASSET_DIR);
    }

    /** Looks for a newer version. Answers through arcUpdateEvent: "ready", "apk" (new APK needed) or "none". */
    @JavascriptInterface
    public void check() {
        if (busy || closed) return;
        busy = true;
        new Thread(() -> {
            String out = "none";
            try { out = fetch(); } catch (Exception e) { Log.w("ArcUpdate", String.valueOf(e)); }
            busy = false; final String r = out;
            main.post(() -> { if (!closed) bridge.getWebView().evaluateJavascript("window.arcUpdateEvent&&arcUpdateEvent('" + r + "')", null); });
        }, "arc-update").start();
    }

    /** Shows the downloaded version now. The page chooses a moment when nothing is open. */
    @JavascriptInterface
    public void apply() {
        main.post(() -> {
            if (closed || ready == null) return;
            String p = ready; ready = null;
            web.edit().putString(PATH, p).commit();
            main.removeCallbacks(watch); main.postDelayed(watch, WATCH);
            bridge.setServerBasePath(p);
        });
    }

    private String fetch() throws Exception {
        JSONObject now = new JSONObject(text(mine("update.json"))), next = new JSONObject(text(get(site + "update.json?t=" + System.currentTimeMillis())));
        String v = next.getString("v");
        if (!v.matches("\\w{6,40}") || next.getLong("at") <= now.getLong("at") || v.equals(now.getString("v"))) return "none";
        if (v.equals(prefs.getString("bad", ""))) return "none";
        long code = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionCode;
        if (next.getInt("native") > code) return "apk";
        File dir = new File(root, v), tmp = new File(root, "new");
        wipe(tmp);
        JSONObject files = next.getJSONObject("files");
        for (Iterator<String> i = files.keys(); i.hasNext(); ) {
            String name = i.next(), sum = files.getString(name); byte[] b = null;
            if (!name.matches("[\\w-]+(/[\\w-]+)*\\.\\w+")) throw new IOException("bad name " + name);
            try { b = mine(name); } catch (IOException e) { /* a new file */ }
            if (b == null || !sum.equals(sha(b))) b = get(site + name + "?v=" + v);
            if (!sum.equals(sha(b))) throw new IOException("checksum " + name);      // the site is still being updated: next time
            if (name.equals("index.html")) b = withLink(b);
            save(new File(tmp, name), b);
        }
        save(new File(tmp, "update.json"), next.toString().getBytes(StandardCharsets.UTF_8));
        wipe(dir);
        if (!tmp.renameTo(dir)) throw new IOException("rename");
        ready = dir.getPath();
        return "ready";
    }

    /** The private sheet link is only inside the APK, never on the website, so it is put back into the page here. */
    private byte[] withLink(byte[] page) throws IOException {
        String html = text(page), at = "<script src=\"js/core.js";
        Matcher m = Pattern.compile("<script>window\\.ARC_LINK=.*?</script>").matcher(text(asset("index.html")));
        if (!html.contains(at)) throw new IOException("core.js tag");
        return (m.find() ? html.replace(at, m.group() + "\n" + at) : html).getBytes(StandardCharsets.UTF_8);
    }

    private byte[] asset(String name) throws IOException { try (InputStream in = ctx.getAssets().open("public/" + name)) { return all(in); } }
    private byte[] mine(String name) throws IOException {
        String p = current(); if (p.isEmpty()) return asset(name);
        try (InputStream in = new FileInputStream(new File(p, name))) { return all(in); }
    }
    private static byte[] get(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(10000); c.setReadTimeout(15000); c.setUseCaches(false);
        try { if (c.getResponseCode() != 200) throw new IOException(c.getResponseCode() + " " + url); return all(c.getInputStream()); }
        finally { c.disconnect(); }
    }
    private static byte[] all(InputStream in) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[16384]; int n;
        while ((n = in.read(b)) > 0) { o.write(b, 0, n); if (o.size() > 20000000) throw new IOException("too big"); }
        return o.toByteArray();
    }
    private static String text(byte[] b) { return new String(b, StandardCharsets.UTF_8); }
    private static String sha(byte[] b) throws Exception {
        StringBuilder s = new StringBuilder();
        for (byte x : MessageDigest.getInstance("SHA-256").digest(b)) s.append(String.format("%02x", x));
        return s.toString();
    }
    private static void save(File f, byte[] b) throws IOException {
        f.getParentFile().mkdirs();
        try (FileOutputStream o = new FileOutputStream(f)) { o.write(b); o.getFD().sync(); }
    }
    private static void wipe(File f) { File[] l = f.listFiles(); if (l != null) for (File x : l) wipe(x); f.delete(); }
    private void tidy(String keep) {
        if (busy) return;
        File[] l = root.listFiles(); if (l == null) return;
        for (File f : l) if (!f.getPath().equals(keep) && !f.getPath().equals(ready)) wipe(f);
    }
    void close() { closed = true; main.removeCallbacks(watch); }
}
