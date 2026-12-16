# Keep bridge interface methods when minification is enabled in future builds
-keepclassmembers class in.paisabachao.app.PaisaBachaoBridge {
    @android.webkit.JavascriptInterface <methods>;
}
