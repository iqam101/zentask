package com.zenthoz.zentask;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.webkit.CookieManager;
import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/** Asks Zen Task for news with the same sign-in as the app, and shows each item once. */
public class AlertWorker extends Worker {
    static final String CHANNEL = "updates";

    public AlertWorker(@NonNull Context c, @NonNull WorkerParameters p) { super(c, p); }

    static void schedule(Context c) {
        Constraints online = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        WorkManager wm = WorkManager.getInstance(c);
        wm.enqueueUniquePeriodicWork("alerts", ExistingPeriodicWorkPolicy.KEEP,
            new PeriodicWorkRequest.Builder(AlertWorker.class, 30, TimeUnit.MINUTES).setConstraints(online).build());
    }

    static void checkNow(Context c) {
        WorkManager.getInstance(c).enqueueUniqueWork("alerts-now", ExistingWorkPolicy.KEEP, new OneTimeWorkRequest.Builder(AlertWorker.class).build());
    }

    static void channel(Context c) {
        c.getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel(CHANNEL, "Payments, tasks and posts", NotificationManager.IMPORTANCE_DEFAULT));
    }

    @NonNull @Override
    public Result doWork() {
        Context c = getApplicationContext();
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return Result.success();
        String base = BuildConfig.BASE;
        String cookie = CookieManager.getInstance().getCookie(base);
        if (cookie == null || !cookie.contains("zt_session=")) return Result.success(); // signed out
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(base + "/api/alerts").openConnection();
            h.setRequestProperty("Cookie", cookie);
            h.setInstanceFollowRedirects(false);
            h.setConnectTimeout(15000);
            h.setReadTimeout(15000);
            int code = h.getResponseCode();
            if (code != 200) return code >= 500 ? Result.retry() : Result.success();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = h.getInputStream()) {
                byte[] b = new byte[8192];
                for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
            }
            show(c, new JSONArray(out.toString("UTF-8")));
            return Result.success();
        } catch (Exception e) {
            return getRunAttemptCount() < 3 ? Result.retry() : Result.success();
        } finally {
            if (h != null) h.disconnect();
        }
    }

    private void show(Context c, JSONArray items) throws Exception {
        channel(c);
        SharedPreferences prefs = c.getSharedPreferences("alerts", Context.MODE_PRIVATE);
        Set<String> seen = prefs.getStringSet("seen", new HashSet<>());
        Set<String> current = new HashSet<>();
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        for (int i = 0; i < items.length(); i++) {
            JSONObject a = items.getJSONObject(i);
            String id = a.getString("id");
            current.add(id);
            if (seen.contains(id)) continue;
            Intent open = new Intent(c, MainActivity.class).setData(Uri.parse("zentask:" + a.getString("path")));
            nm.notify(id, 1, new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_note).setColor(c.getColor(R.color.brand))
                .setContentTitle(a.getString("title")).setContentText(a.getString("body"))
                .setStyle(new Notification.BigTextStyle().bigText(a.getString("body")))
                .setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT))
                .build());
        }
        prefs.edit().putStringSet("seen", current).apply(); // old ids drop off with the server's list
    }
}
