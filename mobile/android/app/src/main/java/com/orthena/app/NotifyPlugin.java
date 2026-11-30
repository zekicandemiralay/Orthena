package com.orthena.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.concurrent.TimeUnit;

/**
 * JS side: lib/notifications.js.
 *   configure({ baseUrl, token, after })  start the background check for this account
 *   markSeen({ after })                   the app itself already showed everything up to `after`
 *   clear()                               sign-out: stop and forget
 *   event "open" { url }                  a notification shown by the worker was tapped
 */
@CapacitorPlugin(name = "OrthenaNotify")
public class NotifyPlugin extends Plugin {
    private static final String WORK = "orthena-notify";

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(NotifyWorker.PREFS, Context.MODE_PRIVATE);
    }

    @Override
    public void load() {
        handleIntent(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handleIntent(intent);
    }

    private void handleIntent(Intent intent) {
        if (intent == null || !intent.hasExtra(NotifyWorker.EXTRA_URL)) return;
        String url = intent.getStringExtra(NotifyWorker.EXTRA_URL);
        intent.removeExtra(NotifyWorker.EXTRA_URL);
        JSObject data = new JSObject();
        data.put("url", url);
        notifyListeners("open", data, true);
    }

    @PluginMethod
    public void configure(PluginCall call) {
        String baseUrl = call.getString("baseUrl");
        String token = call.getString("token");
        String after = call.getString("after", "");
        if (baseUrl == null || baseUrl.isEmpty() || token == null || token.isEmpty()) {
            call.reject("baseUrl and token are required");
            return;
        }
        SharedPreferences sp = prefs();
        SharedPreferences.Editor e = sp.edit().putString("baseUrl", baseUrl.replaceAll("/+$", ""));
        // A new token means a new sign-in: only announce what comes after it.
        if (!token.equals(sp.getString("token", null))) e.putString("after", after);
        e.putString("token", token).apply();

        NotifyWorker.ensureChannels(getContext());
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(NotifyWorker.class, 15, TimeUnit.MINUTES)
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build();
        WorkManager.getInstance(getContext()).enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, req);
        call.resolve();
    }

    @PluginMethod
    public void markSeen(PluginCall call) {
        String after = call.getString("after", "");
        SharedPreferences sp = prefs();
        if (after != null && after.compareTo(sp.getString("after", "")) > 0) sp.edit().putString("after", after).apply();
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        WorkManager.getInstance(getContext()).cancelUniqueWork(WORK);
        prefs().edit().clear().apply();
        call.resolve();
    }
}
