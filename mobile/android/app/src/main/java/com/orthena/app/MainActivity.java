package com.orthena.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Our own plugin (background notification check); must be registered before super.onCreate.
        registerPlugin(NotifyPlugin.class);
        registerPlugin(UpdaterPlugin.class); // in-app update: download the release APK, open the installer
        super.onCreate(savedInstanceState);
    }
}
