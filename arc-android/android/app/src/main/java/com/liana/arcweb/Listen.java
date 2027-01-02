package com.liana.arcweb;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.util.ArrayList;
import org.json.JSONObject;

/** Listens until told to stop. Android's recogniser ends at every pause, so a new session follows each one. Used by web/js/listen.js. */
class Listen {
    private final Activity act;
    private final WebView web;
    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer rec;                   // everything below is used on the main thread only
    private String id, lang;
    private boolean active, stopping, offline;
    private int fails, session;

    Listen(Activity act, WebView web) { this.act = act; this.web = web; }

    @JavascriptInterface
    public void start(String id, String lang) {
        main.post(() -> {
            drop();
            this.id = id; this.lang = lang; active = true; stopping = offline = false; fails = 0;
            if (!SpeechRecognizer.isRecognitionAvailable(act)) { finish("error", "unsupported"); return; }
            open();
        });
    }

    /** Done was pressed: the last words still arrive, then "finished". */
    @JavascriptInterface
    public void stop() {
        main.post(() -> {
            if (!active) return;
            stopping = true;
            if (rec == null) finish("finished", ""); else rec.stopListening();
        });
    }

    @JavascriptInterface
    public void cancel() { main.post(() -> { active = false; drop(); }); }

    void close() { active = false; main.removeCallbacksAndMessages(null); drop(); }

    private void drop() {
        session++;
        if (rec != null) try { rec.destroy(); } catch (RuntimeException e) { Log.w("ArcListen", "destroy", e); }
        rec = null;
    }
    private void tell(String what, String data) {
        web.evaluateJavascript("window.arcListenEvent&&arcListenEvent(" + JSONObject.quote(id) + ",'" + what + "'," + JSONObject.quote(data) + ")", null);
    }
    private void finish(String what, String data) { active = false; drop(); tell(what, data); }

    private void open() {
        if (!active) return;
        if (stopping) { finish("finished", ""); return; }
        final int me = ++session;
        try {
            if (rec == null) rec = SpeechRecognizer.createSpeechRecognizer(act);
            rec.setRecognitionListener(new Ear(me));
            Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
            i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, act.getPackageName());
            i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            // a request only: many phones ignore it, which is why a new session follows each pause
            i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 10000L);
            i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 10000L);
            rec.startListening(i);
        } catch (RuntimeException e) { Log.e("ArcListen", "start", e); again(true, "failed"); }
    }

    /** Next session. After a real failure: a fresh recogniser, a short wait, and giving up when it keeps failing. */
    private void again(boolean failed, String why) {
        tell("again", "");
        if (stopping) { finish("finished", ""); return; }
        if (!failed) { fails = 0; offline = false; open(); return; }
        if (++fails > (offline ? 8 : 5)) { finish("error", why); return; }
        drop();
        main.postDelayed(this::open, Math.min(2000L, 250L * fails));
    }

    private static String first(Bundle b) {
        ArrayList<String> l = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        return l == null || l.isEmpty() || l.get(0) == null ? "" : l.get(0);
    }

    private class Ear implements RecognitionListener {
        private final int me;
        private final long began = SystemClock.elapsedRealtime();
        Ear(int me) { this.me = me; }
        private boolean old() { return !active || me != session; }

        @Override public void onReadyForSpeech(Bundle b) { if (!old()) tell("ready", ""); }
        @Override public void onPartialResults(Bundle b) { if (old()) return; String t = first(b); if (!t.isEmpty()) { fails = 0; offline = false; tell("partial", t); } }
        @Override public void onResults(Bundle b) { if (old()) return; session++; tell("final", first(b)); again(false, ""); }
        @Override public void onError(int code) {
            if (old()) return;
            session++;
            Log.i("ArcListen", "ended with " + code);
            switch (code) {
                case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: finish("error", "not-allowed"); return;
                case SpeechRecognizer.ERROR_NO_MATCH:
                case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: again(SystemClock.elapsedRealtime() - began < 700, "failed"); return;   // only silence
                case 12: case 13:                                       // Indian English is not available on this phone
                    if (offline) { again(true, "network"); return; }    // only not available without internet
                    if (!"en-US".equals(lang)) lang = "en-US";
                    again(true, "unsupported"); return;
                case SpeechRecognizer.ERROR_NETWORK:
                case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: offline = true; again(true, "network"); return;
                case SpeechRecognizer.ERROR_AUDIO: again(true, "audio"); return;
                default: again(true, "failed");
            }
        }
        @Override public void onBeginningOfSpeech() {}
        @Override public void onRmsChanged(float v) {}
        @Override public void onBufferReceived(byte[] b) {}
        @Override public void onEndOfSpeech() {}                        // the words follow in onResults
        @Override public void onEvent(int t, Bundle b) {}
    }
}
