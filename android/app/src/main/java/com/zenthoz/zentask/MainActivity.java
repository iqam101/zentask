package com.zenthoz.zentask;

import android.Manifest;
import android.animation.ObjectAnimator;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.animation.AnticipateInterpolator;
import android.view.animation.OvershootInterpolator;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/** Zen Task in its own window: same pages, same sign-in, plus files, sharing and notifications. */
public class MainActivity extends Activity {
    private static final String BASE = BuildConfig.BASE;
    private static final int FILES = 1;
    private WebView web;
    private View cover;
    private ImageView logo;
    private TextView message;
    private Button retry;
    private ValueCallback<Uri[]> picking;
    private boolean failed;
    private long left;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        cover = cover();
        root.addView(cover, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, i) -> {
                Insets s = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) web.getLayoutParams();
                p.setMargins(s.left, s.top, s.right, s.bottom);
                web.setLayoutParams(p);
                return WindowInsets.CONSUMED;
            });
        } else {
            root.setFitsSystemWindows(true);
            getWindow().setStatusBarColor(getColor(R.color.night));
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setTextZoom(100);
        s.setUserAgentString(s.getUserAgentString() + " ZenTaskApp/" + BuildConfig.VERSION_NAME);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.addJavascriptInterface(new Bridge(), "ZenApp");
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (picking != null) picking.onReceiveValue(null);
                picking = cb;
                try {
                    Intent pick = params.createIntent();
                    if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    startActivityForResult(pick, FILES);
                    return true;
                } catch (ActivityNotFoundException e) {
                    picking = null;
                    toast("No app can choose files on this phone");
                    return false;
                }
            }
        });
        web.setDownloadListener((url, agent, disposition, type, size) -> download(url, disposition, type));
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::back);

        AlertWorker.channel(this);
        AlertWorker.schedule(this);
        // Load the page again rather than restoring a saved copy, which could belong to an older release.
        String page = state == null ? null : state.getString("page");
        web.loadUrl(page != null && ours(Uri.parse(page)) ? page : target(getIntent()));
    }

    /** Dark cover with the logo while the first page loads; also the "no internet" screen. */
    private View cover() {
        float d = getResources().getDisplayMetrics().density;
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding((int) (32 * d), 0, (int) (32 * d), 0);
        box.setBackgroundColor(getColor(R.color.night));
        box.setClickable(true);
        logo = new ImageView(this);
        logo.setImageResource(R.drawable.ic_z);
        box.addView(logo, new LinearLayout.LayoutParams((int) (190 * d), (int) (190 * d)));
        message = new TextView(this);
        message.setTextColor(Color.WHITE);
        message.setTextSize(17);
        message.setGravity(Gravity.CENTER);
        message.setText("Zen Task can't be reached. Check your internet, then try again.");
        message.setVisibility(View.GONE);
        box.addView(message);
        retry = new Button(this);
        retry.setText("Try again");
        retry.setAllCaps(false);
        retry.setMinHeight((int) (52 * d));
        retry.setVisibility(View.GONE);
        retry.setOnClickListener(v -> { offline(false); failed = false; web.reload(); });
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-2, -2);
        p.topMargin = (int) (20 * d);
        box.addView(retry, p);
        if (ObjectAnimator.areAnimatorsEnabled()) {
            logo.setScaleX(.8f);
            logo.setScaleY(.8f);
            logo.animate().scaleX(1).scaleY(1).setDuration(420).setInterpolator(new OvershootInterpolator(2.2f));
        }
        return box;
    }

    private void offline(boolean on) {
        if (on) { cover.animate().cancel(); logo.animate().cancel(); logo.setScaleX(1); logo.setScaleY(1); cover.setAlpha(1); cover.setVisibility(View.VISIBLE); }
        message.setVisibility(on ? View.VISIBLE : View.GONE);
        retry.setVisibility(on ? View.VISIBLE : View.GONE);
        bars(on);
    }

    /** Light icons over the dark cover, dark icons over the white pages. */
    private void bars(boolean dark) {
        if (Build.VERSION.SDK_INT < 30) return;
        int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        WindowInsetsController c = getWindow().getInsetsController();
        if (c != null) c.setSystemBarsAppearance(dark ? 0 : light, light);
    }

    private String target(Intent i) {
        Uri u = i == null ? null : i.getData();
        String path = u != null && "zentask".equals(u.getScheme()) ? u.getSchemeSpecificPart() : "/";
        return BASE + (path != null && path.startsWith("/") && !path.startsWith("//") ? path : "/");
    }

    private static boolean ours(Uri u) { return BASE.equals(u.getScheme() + "://" + u.getAuthority()); }

    private class Pages extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (ours(u)) return false;
            if (!r.isForMainFrame()) return false;
            String s = u.getScheme();
            if (!"https".equals(s) && !"http".equals(s) && !"mailto".equals(s) && !"tel".equals(s) && !"whatsapp".equals(s)) return true;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, u)); // WhatsApp, Stripe, Google sign-in and so on
            } catch (ActivityNotFoundException e) {
                toast("No app can open this link");
            }
            return true;
        }

        @Override
        public void onPageStarted(WebView v, String url, Bitmap icon) { failed = false; }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (!r.isForMainFrame()) return;
            failed = true;
            offline(true);
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            if (failed || cover.getVisibility() != View.VISIBLE) return;
            bars(false);
            if (ObjectAnimator.areAnimatorsEnabled()) {
                logo.animate().scaleX(1.25f).scaleY(1.25f).setInterpolator(new AnticipateInterpolator(2f)).setDuration(260);
                cover.animate().alpha(0).setStartDelay(90).setDuration(230).withEndAction(() -> cover.setVisibility(View.GONE));
            } else cover.setVisibility(View.GONE);
            CookieManager.getInstance().flush();
            askNotifications();
        }
    }

    private void askNotifications() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 2);
        else AlertWorker.checkNow(this);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        if (code == 2) AlertWorker.checkNow(this);
    }

    private void download(String url, String disposition, String type) {
        Uri u = Uri.parse(url);
        if (!ours(u)) return;
        String name = URLUtil.guessFileName(url, disposition, type);
        DownloadManager.Request q = new DownloadManager.Request(u);
        q.addRequestHeader("Cookie", CookieManager.getInstance().getCookie(BASE));
        q.setMimeType(type);
        q.setTitle(name);
        q.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        q.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
        getSystemService(DownloadManager.class).enqueue(q);
        toast("Downloading " + name);
    }

    /** Only Zen Task's own pages load in this window, so only they can reach this. */
    private class Bridge {
        @JavascriptInterface
        public void saveFile(String name, String type, String base64) {
            String safe = name.replaceAll("[\\\\/:*?\"<>|]", "-");
            try {
                byte[] data = Base64.decode(base64, Base64.DEFAULT);
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.Downloads.DISPLAY_NAME, safe);
                    v.put(MediaStore.Downloads.MIME_TYPE, type);
                    Uri at = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                    try (OutputStream o = getContentResolver().openOutputStream(at)) { o.write(data); }
                    Intent open = new Intent(Intent.ACTION_VIEW).setDataAndType(at, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    runOnUiThread(() -> {
                        toast("Saved to Downloads: " + safe);
                        try { startActivity(open); } catch (ActivityNotFoundException ignored) { }
                    });
                } else {
                    File f = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), safe);
                    try (OutputStream o = new FileOutputStream(f)) { o.write(data); }
                    runOnUiThread(() -> toast("Saved: " + f.getPath()));
                }
            } catch (Exception e) {
                runOnUiThread(() -> toast("The file could not be saved"));
            }
        }
    }

    private void toast(String t) { Toast.makeText(this, t, Toast.LENGTH_LONG).show(); }

    private void back() {
        if (web.canGoBack()) web.goBack();
        else moveTaskToBack(true);
    }

    @Override
    public void onBackPressed() { back(); }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code != FILES || picking == null) return;
        Uri[] files = WebChromeClient.FileChooserParams.parseResult(result, data);
        if (result == RESULT_OK && data != null && data.getClipData() != null) {
            files = new Uri[data.getClipData().getItemCount()];
            for (int i = 0; i < files.length; i++) files[i] = data.getClipData().getItemAt(i).getUri();
        }
        picking.onReceiveValue(files);
        picking = null;
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (i.getData() != null) web.loadUrl(target(i));
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("page", web.getUrl());
    }

    @Override
    protected void onPause() {
        super.onPause();
        left = SystemClock.elapsedRealtime();
        CookieManager.getInstance().flush();
        web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        if (left > 0 && SystemClock.elapsedRealtime() - left > 30_000) web.evaluateJavascript("window.dispatchEvent(new Event('zen:resume'))", null);
    }
}
