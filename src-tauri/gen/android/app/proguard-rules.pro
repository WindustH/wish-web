# The native Tauri runtime looks this method up by JNI name at startup. Keep it
# even when an incremental/staged build does not regenerate proguard-tauri.pro.
-keep class io.github.windusth.wish.TauriActivity {
    public app.tauri.plugin.PluginManager getPluginManager();
}
