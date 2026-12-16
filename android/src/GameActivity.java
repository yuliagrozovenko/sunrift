package ru.yuliagrozovenko.sunrift;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

public final class GameActivity extends Activity {
    private WebView game;
    private boolean handlingBack;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(28,16,41));
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets edges = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(edges.left, edges.top, edges.right, edges.bottom);
                return insets;
            });
            root.requestApplyInsets();
        }
        try {
            game = new WebView(this);
            game.setBackgroundColor(Color.TRANSPARENT);
            game.setOverScrollMode(View.OVER_SCROLL_NEVER);
            game.setSaveEnabled(false);
            WebSettings settings = game.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(false);
            settings.setBlockNetworkLoads(true);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            settings.setGeolocationEnabled(false);
            game.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    return true;
                }
                @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    root.removeView(view);
                    view.destroy();
                    game = null;
                    failure();
                    return true;
                }
            });
            root.addView(game);
            // Origin служит только для DOM Storage. Все ресурсы уже находятся внутри APK.
            game.loadDataWithBaseURL("https://appassets.androidplatform.net/", readGame(),
                "text/html", "UTF-8", null);
            if (Build.VERSION.SDK_INT >= 33) {
                getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
            }
        } catch (IOException | RuntimeException error) {
            failure();
        }
    }

    private String readGame() throws IOException {
        try (InputStream input = getAssets().open("index.html")) {
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] bytes = new byte[16384];
            int count;
            while ((count = input.read(bytes)) != -1) output.write(bytes, 0, count);
            return new String(output.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private void failure() {
        if (!isFinishing() && !isDestroyed()) {
            new AlertDialog.Builder(this).setTitle("Не удалось открыть арену")
                .setMessage("Обновите Android System WebView и перезапустите игру.")
                .setPositiveButton("Выйти", (dialog, id) -> finish())
                .setOnCancelListener(dialog -> finish()).show();
        }
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        back();
    }

    private void back() {
        if (game == null || handlingBack) return;
        handlingBack = true;
        game.evaluateJavascript("typeof window.sunriftBack==='function' && window.sunriftBack()", result -> {
            handlingBack = false;
            if (!"true".equals(result) && !isFinishing() && !isDestroyed()) {
                new AlertDialog.Builder(this).setTitle("Выйти из игры?")
                    .setMessage("Прогресс кампании хранится на этом устройстве.")
                    .setNegativeButton("Остаться", null)
                    .setPositiveButton("Выйти", (dialog, id) -> finish()).show();
            }
        });
    }

    @Override protected void onPause() {
        if (game != null) {
            game.evaluateJavascript("window.sunriftPause && window.sunriftPause()", null);
            game.onPause();
        }
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        if (game != null) game.onResume();
    }

    @Override protected void onDestroy() {
        if (game != null) {
            if (game.getParent() != null) ((FrameLayout) game.getParent()).removeView(game);
            game.destroy();
            game = null;
        }
        super.onDestroy();
    }
}
