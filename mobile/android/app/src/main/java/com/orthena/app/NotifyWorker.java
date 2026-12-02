package com.orthena.app;

import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationChannelCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/**
 * The background notification check (about every 15 minutes, by WorkManager;
 * no Google services): asks the server for unread notifications newer than the
 * last one seen and shows them. Cancellations come on the high-priority
 * "important" channel (heads-up, sound).
 *
 * It authenticates with a device token (not the login cookie) that can only
 * read this account's notification feed; sign-out revokes it.
 */
public class NotifyWorker extends Worker {
    static final String PREFS = "orthena_notify";
    static final String EXTRA_URL = "orthena_url";

    public NotifyWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String base = sp.getString("baseUrl", null);
        String token = sp.getString("token", null);
        String after = sp.getString("after", "");
        if (base == null || token == null) return Result.success();

        HttpURLConnection conn = null;
        try {
            URL url = new URL(base + "/api/notify/feed?after=" + URLEncoder.encode(after, "UTF-8"));
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(15000);
            conn.setRequestProperty("Authorization", "Bearer " + token);
            conn.setRequestProperty("Accept", "application/json");
            int code = conn.getResponseCode();
            if (code == 401) {
                // Signed out or revoked from somewhere else: stop until the app configures us again.
                sp.edit().remove("token").apply();
                return Result.success();
            }
            if (code != 200) return Result.retry();

            JSONObject json = new JSONObject(read(conn.getInputStream()));
            JSONArray items = json.optJSONArray("items");
            String newest = after;
            if (items != null) {
                for (int i = 0; i < items.length(); i++) {
                    JSONObject it = items.getJSONObject(i);
                    show(ctx, it);
                    String created = it.optString("created_at", "");
                    if (created.compareTo(newest) > 0) newest = created;
                }
            }
            sp.edit().putString("after", newest).apply();
            return Result.success();
        } catch (Exception e) {
            return Result.retry();
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String read(InputStream in) throws Exception {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null) sb.append(line);
        }
        return sb.toString();
    }

    /** The app creates these from JS too (with translated names); here only if missing. */
    static void ensureChannels(Context ctx) {
        NotificationManagerCompat nm = NotificationManagerCompat.from(ctx);
        if (nm.getNotificationChannelCompat("important") == null) {
            nm.createNotificationChannel(new NotificationChannelCompat.Builder("important", NotificationManager.IMPORTANCE_HIGH)
                    .setName("Important").setVibrationEnabled(true).build());
        }
        if (nm.getNotificationChannelCompat("updates") == null) {
            nm.createNotificationChannel(new NotificationChannelCompat.Builder("updates", NotificationManager.IMPORTANCE_DEFAULT)
                    .setName("Updates").build());
        }
    }

    static void show(Context ctx, JSONObject it) {
        ensureChannels(ctx);
        boolean important = it.optBoolean("important", false);
        String id = it.optString("id", String.valueOf(System.currentTimeMillis()));

        Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (open == null) open = new Intent(ctx, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        open.putExtra(EXTRA_URL, it.optString("url", "/notifications"));
        PendingIntent pi = PendingIntent.getActivity(ctx, id.hashCode(), open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        String title = it.optString("title", "Orthena");
        String body = it.optString("body", "");
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, important ? "important" : "updates")
                .setSmallIcon(R.drawable.ic_stat_notify)
                .setColor(0xFF7E22CE)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(important ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_DEFAULT)
                .setCategory(important ? NotificationCompat.CATEGORY_EVENT : NotificationCompat.CATEGORY_MESSAGE)
                .setAutoCancel(true)
                .setContentIntent(pi);
        try {
            NotificationManagerCompat.from(ctx).notify(id.hashCode(), b.build());
        } catch (SecurityException e) {
            // POST_NOTIFICATIONS not granted (Android 13+): nothing to show.
        }
    }
}
