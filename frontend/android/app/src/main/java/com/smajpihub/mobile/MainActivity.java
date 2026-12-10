package com.smajpihub.mobile;

import android.os.Bundle;
import android.os.Build;
import android.graphics.Color;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.app.PictureInPictureParams;
import android.app.RemoteAction;
import android.app.PendingIntent;
import android.content.*;
import android.content.res.Configuration;
import android.graphics.drawable.Icon;
import android.util.Rational;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.util.Arrays;

public class MainActivity extends BridgeActivity {
    private final BroadcastReceiver pipReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            String action = intent.getStringExtra("control");
            if (!Arrays.asList("toggle", "back", "forward").contains(action)) return;
            bridge.getWebView().evaluateJavascript("window.dispatchEvent(new CustomEvent('smaj:pip-action',{detail:'" + action + "'}))", null);
        }
    };
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SmajPermissionsPlugin.class);
        registerPlugin(SmajAdsPlugin.class);
        registerPlugin(SmajMediaPlugin.class);
        registerPlugin(SmajGalleryPlugin.class);
        registerPlugin(SmajUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        installStatusBarInset();
        showStartupLoader();
        configureTransparentStatusBar();
        bridge.getWebView().setWebChromeClient(new SmajWebChromeClient(bridge));
        bridge.getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
        ContextCompat.registerReceiver(this, pipReceiver, new IntentFilter(getPackageName() + ".PIP_CONTROL"), ContextCompat.RECEIVER_NOT_EXPORTED);
    }
    private android.widget.FrameLayout startupLoader;
    private final android.os.Handler startupHandler = new android.os.Handler(android.os.Looper.getMainLooper());
    private long startupDeadline;
    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
    private void showStartupLoader() {
        startupLoader = new android.widget.FrameLayout(this);
        startupLoader.setBackgroundColor(Color.WHITE);
        startupLoader.setClickable(true);
        android.widget.ImageView logo = new android.widget.ImageView(this);
        logo.setImageResource(R.mipmap.ic_launcher);
        logo.setScaleType(android.widget.ImageView.ScaleType.FIT_CENTER);
        android.widget.FrameLayout.LayoutParams logoParams = new android.widget.FrameLayout.LayoutParams(dp(160), dp(160), android.view.Gravity.CENTER);
        startupLoader.addView(logo, logoParams);
        android.widget.ProgressBar spinner = new android.widget.ProgressBar(this);
        spinner.setIndeterminate(true);
        spinner.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(Color.rgb(8, 103, 128)));
        android.widget.FrameLayout.LayoutParams spinnerParams = new android.widget.FrameLayout.LayoutParams(dp(28), dp(28), android.view.Gravity.CENTER);
        spinner.setTranslationY(dp(104));
        startupLoader.addView(spinner, spinnerParams);
        addContentView(startupLoader, new android.view.ViewGroup.LayoutParams(-1, -1));
        startupDeadline = android.os.SystemClock.uptimeMillis() + 15000;
        startupHandler.post(checkStartupReady);
    }
    private final Runnable checkStartupReady = new Runnable() {
        @Override public void run() {
            if (startupLoader == null || isFinishing() || isDestroyed()) return;
            if (android.os.SystemClock.uptimeMillis() >= startupDeadline) {
                hideStartupLoader();
                return;
            }
            bridge.getWebView().evaluateJavascript("(function(){document.documentElement.classList.add('smaj-native-status-inset');var r=document.getElementById('root');return document.readyState !== 'loading' && !!(r && r.firstElementChild);})()", result -> {
                if (startupLoader == null) return;
                if ("true".equals(result)) {
                    bridge.getWebView().postVisualStateCallback(1L, new android.webkit.WebView.VisualStateCallback() {
                        @Override public void onComplete(long requestId) { hideStartupLoader(); }
                    });
                }
                startupHandler.postDelayed(this, 150);
            });
        }
    };
    private void hideStartupLoader() {
        startupHandler.removeCallbacks(checkStartupReady);
        if (startupLoader != null) {
            android.view.ViewParent parent = startupLoader.getParent();
            if (parent instanceof android.view.ViewGroup) ((android.view.ViewGroup) parent).removeView(startupLoader);
            startupLoader = null;
            configureTransparentStatusBar();
        }
    }
    private void installStatusBarInset() {
        View web = bridge.getWebView();
        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(web, (view, insets) -> {
            int top = insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.statusBars() | androidx.core.view.WindowInsetsCompat.Type.displayCutout()).top;
            int imeBottom = insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.ime()).bottom;
            android.view.ViewGroup.LayoutParams params = view.getLayoutParams();
            if (params instanceof android.view.ViewGroup.MarginLayoutParams) {
                android.view.ViewGroup.MarginLayoutParams margins = (android.view.ViewGroup.MarginLayoutParams) params;
                int desiredTop = top > 0 ? top + dp(4) : 0;
                int desiredBottom = Math.max(0, imeBottom);
                if (margins.topMargin != desiredTop || margins.bottomMargin != desiredBottom) {
                    margins.topMargin = desiredTop;
                    margins.bottomMargin = desiredBottom;
                    view.setLayoutParams(margins);
                }
            }
            return insets;
        });
        androidx.core.view.ViewCompat.requestApplyInsets(web);
    }
    private void configureTransparentStatusBar() {
        Window window = getWindow();
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(Color.TRANSPARENT);
        WindowCompat.setDecorFitsSystemWindows(window, false);

        View decor = window.getDecorView();
        decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
        controller.setAppearanceLightStatusBars(startupLoader != null);
    }
    @Override public void onResume() {
        super.onResume();
        SeasonalIcons.sync(this);
        configureTransparentStatusBar();
        if (bridge != null && bridge.getWebView() != null) {
            androidx.core.view.ViewCompat.requestApplyInsets(bridge.getWebView());
        }
    }
    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) configureTransparentStatusBar();
    }
    @android.annotation.TargetApi(Build.VERSION_CODES.O)
    public PictureInPictureParams pipParams(boolean playing) {
        return new PictureInPictureParams.Builder().setAspectRatio(new Rational(16, 9)).setActions(Arrays.asList(
            pipAction("back", "Back 10 seconds", android.R.drawable.ic_media_rew, 1),
            pipAction("toggle", playing ? "Pause" : "Play", playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play, 2),
            pipAction("forward", "Forward 10 seconds", android.R.drawable.ic_media_ff, 3))).build();
    }
    public void preparePictureInPicture(Runnable enter) {
        if (bridge == null || bridge.getWebView() == null) {
            enter.run();
            return;
        }
        bridge.getWebView().evaluateJavascript("document.documentElement.classList.add('smaj-native-pip')", result -> bridge.getWebView().postDelayed(enter, 80));
    }
    public void updatePipUi(boolean active) {
        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().evaluateJavascript("document.documentElement.classList." + (active ? "add" : "remove") + "('smaj-native-pip')", null);
        }
    }
    @android.annotation.TargetApi(Build.VERSION_CODES.O)
    @Override public void onPictureInPictureModeChanged(boolean active, Configuration configuration) {
        super.onPictureInPictureModeChanged(active, configuration);
        updatePipUi(active);
    }
    @Override public void onDestroy() {
        hideStartupLoader();
        unregisterReceiver(pipReceiver);
        super.onDestroy();
    }
    @android.annotation.TargetApi(Build.VERSION_CODES.O)
    private RemoteAction pipAction(String control, String title, int icon, int code) {
        Intent intent = new Intent(getPackageName() + ".PIP_CONTROL").setPackage(getPackageName());
        intent.putExtra("control", control);
        PendingIntent pending = PendingIntent.getBroadcast(this, code, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new RemoteAction(Icon.createWithResource(this, icon), title, title, pending);
    }
}
