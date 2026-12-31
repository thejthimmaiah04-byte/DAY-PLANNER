package com.liana.arcweb;

import android.content.Context;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private WebView printView;                    // kept until the print screen has read it

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getBridge().getWebView().addJavascriptInterface(new ArcStore(getFilesDir()), "ArcStore");
        getBridge().getWebView().addJavascriptInterface(new Printer(), "ArcPrint");
        // The page decides what Back does. It answers "exit" when the app should close.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() == null || getBridge().getWebView() == null) { finish(); return; }
                getBridge().getWebView().evaluateJavascript(
                    "(function(){try{return arcBack()}catch(e){return 'exit'}})()",
                    answer -> { if (!"\"ok\"".equals(answer)) finish(); });
            }
        });
    }

    /** Opens Android's print screen (which includes "Save as PDF") for a finished report. */
    private class Printer {
        @JavascriptInterface
        public void print(String html, String name) {
            runOnUiThread(() -> {
                printView = new WebView(MainActivity.this);
                printView.setWebViewClient(new WebViewClient() {
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                        pm.print(name, view.createPrintDocumentAdapter(name),
                            new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
                    }
                });
                printView.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
            });
        }
    }
}
