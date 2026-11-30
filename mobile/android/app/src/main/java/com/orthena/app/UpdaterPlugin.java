package com.orthena.app;

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;

import androidx.core.content.FileProvider;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;

/**
 * In-app update (same as the other Quarc apps): downloads the release APK with
 * Android's DownloadManager (progress in the notification shade), then opens
 * Android's installer for it. Android installs it over this app because it is
 * signed with the same key. JS side: lib/updates.js installUpdate().
 */
@CapacitorPlugin(name = "Updater")
public class UpdaterPlugin extends Plugin {
    private static final String FILE = "orthena-update.apk";

    @PluginMethod
    public void downloadUpdate(PluginCall call) {
        String url = call.getString("url");
        String version = call.getString("version", "");
        if (url == null || !url.startsWith("https://")) {
            call.reject("https url required");
            return;
        }
        Context ctx = getContext();
        File dest = new File(ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), FILE);
        if (dest.exists()) dest.delete();

        DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
        req.setTitle("Orthena " + version);
        req.setDescription("Downloading update…");
        req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        req.setDestinationInExternalFilesDir(ctx, Environment.DIRECTORY_DOWNLOADS, FILE);
        req.setMimeType("application/vnd.android.package-archive");
        req.setAllowedOverMetered(true);
        req.setAllowedOverRoaming(true);

        DownloadManager dm = (DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE);
        long downloadId = dm.enqueue(req);

        BroadcastReceiver onComplete = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) != downloadId) return;
                installApk(context);
                try {
                    context.unregisterReceiver(this);
                } catch (Exception ignored) {
                }
            }
        };
        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            // The broadcast comes from the system's download manager, so it must be exported.
            ctx.registerReceiver(onComplete, filter, Context.RECEIVER_EXPORTED);
        } else {
            ctx.registerReceiver(onComplete, filter);
        }
        call.resolve();
    }

    private void installApk(Context context) {
        File file = new File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), FILE);
        if (!file.exists()) return;
        Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", file);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        context.startActivity(intent);
    }
}
