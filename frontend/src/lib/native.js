// Capacitor (the Android app) — plugins are reached through the bridge, so the
// web build carries no native code and simply finds nothing on other platforms.

export const isNative = () => typeof window !== 'undefined' && !!window.Capacitor?.isNativePlatform?.();

export const plugin = (name) => (isNative() ? window.Capacitor.Plugins?.[name] || null : null);

// The desktop app (Tauri) shows this page from the server and exposes its
// plugins on window.__TAURI__ (notification, shell) to this address only.
export const desktop = () => (typeof window !== 'undefined' ? window.__TAURI__ || null : null);

/** tel:, mailto: and other sites: the desktop app hands them to the system; elsewhere the browser does. */
export function openExternal(url) {
  const shell = desktop()?.shell;
  if (shell?.open) {
    shell.open(url).catch(() => {});
    return;
  }
  window.location.href = url;
}
