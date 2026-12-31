package com.liana.arcweb;

import android.util.Log;
import android.webkit.JavascriptInterface;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** One small file per saved value, written immediately. Used by web/js/keep.js. */
class ArcStore {
    private final File dir;

    ArcStore(File parent) { dir = new File(parent, "arc-store"); dir.mkdirs(); }

    private File file(String key) throws IOException { return new File(dir, "k_" + URLEncoder.encode(key, "UTF-8")); }

    @JavascriptInterface
    public synchronized boolean set(String key, String value) {
        try {
            File f = file(key), tmp = new File(dir, "tmp");
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                out.write(value.getBytes(StandardCharsets.UTF_8));
                if (key.equals("meridian.tasks")) out.getFD().sync();      // survives a flat battery too
            }
            return tmp.renameTo(f);
        } catch (IOException e) { Log.e("ArcStore", "set " + key, e); return false; }
    }

    @JavascriptInterface
    public synchronized boolean remove(String key) {
        try { File f = file(key); return !f.exists() || f.delete(); }
        catch (IOException e) { Log.e("ArcStore", "remove " + key, e); return false; }
    }

    @JavascriptInterface
    public synchronized boolean clear() {
        boolean ok = true; File[] all = dir.listFiles();
        if (all != null) for (File f : all) ok &= f.delete();
        return ok;
    }

    /** Everything saved, as one JSON object. A value that cannot be read makes the whole copy untrusted ("{}"). */
    @JavascriptInterface
    public synchronized String load() {
        JSONObject out = new JSONObject(); File[] all = dir.listFiles();
        try {
            if (all != null) for (File f : all) {
                if (!f.getName().startsWith("k_")) continue;
                byte[] b = new byte[(int) f.length()];
                try (FileInputStream in = new FileInputStream(f)) {
                    int at = 0, n; while (at < b.length && (n = in.read(b, at, b.length - at)) > 0) at += n;
                }
                out.put(URLDecoder.decode(f.getName().substring(2), "UTF-8"), new String(b, StandardCharsets.UTF_8));
            }
            return out.toString();
        } catch (Exception e) { Log.e("ArcStore", "load", e); return "{}"; }
    }
}
