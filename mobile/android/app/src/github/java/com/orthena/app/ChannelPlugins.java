package com.orthena.app;

import com.getcapacitor.BridgeActivity;

/** GitHub builds: the in-app updater (downloads the release APK, opens Android's installer). */
final class ChannelPlugins {
    static void register(BridgeActivity activity) {
        activity.registerPlugin(UpdaterPlugin.class);
    }
}
