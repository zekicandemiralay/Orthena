package com.orthena.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Our own plugins; they must be registered before super.onCreate.
        registerPlugin(NotifyPlugin.class); // background notification check (no Firebase)
        ChannelPlugins.register(this); // the updater, in GitHub builds
        super.onCreate(savedInstanceState);
    }
}
