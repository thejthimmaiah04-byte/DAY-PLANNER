package com.liana.arcweb;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Log;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** Speaks with the phone's own speech engine. Used by web/js/speech.js. */
class Speech {
    private final Activity act;
    private final WebView web;
    private final AudioManager audio;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable quiet;
    private TextToSpeech tts;
    private boolean ready, failed, closed;
    private long openedAt;
    private String[] waiting;                       // id, text, voice, rate: asked for before the engine was ready

    Speech(Activity act, WebView web) {
        this.act = act; this.web = web;
        audio = (AudioManager) act.getSystemService(Context.AUDIO_SERVICE);
        quiet = () -> audio.abandonAudioFocus(null);
        act.setVolumeControlStream(AudioManager.STREAM_MUSIC);      // the volume buttons change ARC's voice
        open();
    }

    private synchronized void open() {
        if (closed) return;
        ready = failed = false; openedAt = System.currentTimeMillis();
        final TextToSpeech[] mine = new TextToSpeech[1];
        mine[0] = new TextToSpeech(act.getApplicationContext(), status -> main.post(() -> opened(mine[0], status)));
        tts = mine[0];
    }

    private synchronized void opened(TextToSpeech t, int status) {
        if (closed || t != tts) return;
        ready = status == TextToSpeech.SUCCESS; failed = !ready;
        if (ready) tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) { tell(id, "start"); }
            @Override public void onDone(String id) { tell(id, "done"); main.postDelayed(quiet, 1500); }
            @Override public void onError(String id) { tell(id, "error"); }
            @Override public void onError(String id, int code) { Log.w("ArcSpeech", "error " + code); tell(id, "error"); }
            @Override public void onStop(String id, boolean interrupted) { tell(id, "stopped"); }
        });
        String[] w = waiting; waiting = null;
        if (w != null) { if (ready) say(w, true); else tell(w[0], "error"); }
        run("typeof populateVoicePanel==='function'&&populateVoicePanel()");
    }

    private void run(String js) { main.post(() -> { if (!closed) web.evaluateJavascript(js, null); }); }
    private void tell(String id, String what) { run("window.arcSpeechEvent&&arcSpeechEvent(" + JSONObject.quote(id) + ",'" + what + "')"); }

    private void say(String[] w, boolean again) {
        try {
            Voice pick = null; Set<Voice> all = tts.getVoices();
            if (all != null) for (Voice v : all) if (v.getName().equals(w[2])) pick = v;
            if (pick == null || tts.setVoice(pick) != TextToSpeech.SUCCESS) {
                if (tts.setLanguage(new Locale("en", "IN")) < 0) tts.setLanguage(Locale.ENGLISH);
            }
            tts.setSpeechRate(Float.parseFloat(w[3]));
            main.removeCallbacks(quiet);
            audio.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK);
            if (tts.speak(w[1], TextToSpeech.QUEUE_FLUSH, new Bundle(), w[0]) == TextToSpeech.SUCCESS) return;
        } catch (RuntimeException e) { Log.e("ArcSpeech", "speak", e); }
        if (again) { tell(w[0], "error"); return; }
        try { tts.shutdown(); } catch (RuntimeException e) { Log.e("ArcSpeech", "shutdown", e); }
        waiting = w; open();                        // the engine was closed or updated meanwhile: start it again, once
    }

    @JavascriptInterface
    public synchronized void speak(String id, String text, String voice, double rate) {
        String[] w = { id, text, voice, String.valueOf(rate) };
        if (ready) { say(w, false); return; }
        waiting = w;
        if (failed) open();
    }

    @JavascriptInterface
    public synchronized void stop() {
        waiting = null;
        if (ready) tts.stop();
        main.postDelayed(quiet, 1500);
    }

    /** English voices that can be used now, as JSON. "[]" while the engine is starting or when there is none. */
    @JavascriptInterface
    public synchronized String voices() {
        JSONArray out = new JSONArray();
        if (failed && System.currentTimeMillis() - openedAt > 5000) open();     // an engine may have been installed since
        if (!ready) return "[]";
        try {
            Set<Voice> all = tts.getVoices();
            if (all != null) for (Voice v : all) {
                if (!"en".equals(v.getLocale().getLanguage())) continue;
                if (v.getFeatures() != null && v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                out.put(new JSONObject().put("name", v.getName()).put("lang", v.getLocale().toLanguageTag()).put("online", v.isNetworkConnectionRequired()));
            }
        } catch (Exception e) { Log.e("ArcSpeech", "voices", e); }
        return out.toString();
    }

    @JavascriptInterface
    public int volume() { return audio.getStreamVolume(AudioManager.STREAM_MUSIC); }

    @JavascriptInterface
    public void awake(boolean on) {
        main.post(() -> {
            if (on) act.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else act.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }

    @JavascriptInterface
    public void settings() {
        main.post(() -> {
            try { act.startActivity(new Intent("com.android.settings.TTS_SETTINGS")); }
            catch (RuntimeException e) { act.startActivity(new Intent(android.provider.Settings.ACTION_SETTINGS)); }
        });
    }

    synchronized void close() {
        closed = true; main.removeCallbacksAndMessages(null); audio.abandonAudioFocus(null);
        if (tts != null) tts.shutdown();
    }
}
