package `in`.paisabachao.app

import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.net.Uri
import android.os.Bundle
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream

/**
 * Native Android shell loading the built PaisaBachao web bundle over HTTPS
 * via WebViewAssetLoader (no cleartext traffic, no file:// access).
 */
class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private lateinit var store: SuggestionStore

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = SuggestionStore(this)

        val isDebuggable = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        WebView.setWebContentsDebuggingEnabled(isDebuggable)

        webView = WebView(this)
        setContentView(webView)

        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain(APP_HOST)
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(false)
        }

        webView.addJavascriptInterface(PaisaBachaoBridge(this, store), "PaisaBachaoAndroid")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                val url = request.url
                if (url.host != APP_HOST) return null

                val path = url.path.orEmpty()
                val mappedUri = if (path.isEmpty() || path == "/") {
                    Uri.parse("https://$APP_HOST/www/index.html")
                } else if (path.startsWith("/www/")) {
                    url
                } else {
                    Uri.parse("https://$APP_HOST/www$path")
                }

                val response = assetLoader.shouldInterceptRequest(mappedUri)
                if (response != null) return response

                // SPA fallback for client-side routes (/app, /app/expenses, /app/settings, /privacy)
                if (request.isForMainFrame && !path.substringAfterLast('/').contains('.')) {
                    return assetLoader.shouldInterceptRequest(
                        Uri.parse("https://$APP_HOST/www/index.html"),
                    )
                }

                return WebResourceResponse(
                    "text/plain",
                    "UTF-8",
                    404,
                    "Not Found",
                    emptyMap(),
                    ByteArrayInputStream(ByteArray(0)),
                )
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest,
            ): Boolean {
                val url = request.url
                if (url.host == APP_HOST) {
                    return false
                }
                // Keep external URLs out of the privileged WebView bridge
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, url))
                    true
                } catch (_: Exception) {
                    true
                }
            }
        }

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (webView.canGoBack()) {
                        webView.goBack()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            },
        )

        webView.loadUrl("https://$APP_HOST/app")
    }

    override fun onResume() {
        super.onResume()
        // Notify web layer so revoked/granted permission status & new drafts refresh immediately
        if (::webView.isInitialized) {
            webView.post {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('paisabachao-android-resume'));",
                    null,
                )
            }
        }
    }

    override fun onDestroy() {
        if (::webView.isInitialized) {
            webView.removeJavascriptInterface("PaisaBachaoAndroid")
            webView.destroy()
        }
        super.onDestroy()
    }

    companion object {
        private const val APP_HOST = "appassets.androidplatform.net"
    }
}
