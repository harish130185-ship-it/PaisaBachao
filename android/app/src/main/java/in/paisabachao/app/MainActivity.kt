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
 * - External OAuth / auth URLs open in the system browser and return strictly
 *   via verified HTTPS Android App Links (/auth/callback, /reset-password).
 * - Never sends appassets.androidplatform.net to Supabase as an auth callback.
 * - Forwards foreground notification updates immediately without reopening the app.
 */
class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private lateinit var store: SuggestionStore

    private val pendingUpdateListener: () -> Unit = {
        if (::webView.isInitialized) {
            webView.post {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('paisabachao-android-pending-updated'));",
                    null,
                )
            }
        }
    }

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

                // SPA fallback for client-side routes (/app, /auth/callback, /reset-password, etc.)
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
                if (url.host == APP_HOST && url.scheme == "https") {
                    return false
                }
                // Keep external URLs (including Google OAuth) strictly in the system browser
                if (url.scheme == "https" || url.scheme == "http") {
                    return try {
                        val browserIntent = Intent(Intent.ACTION_VIEW, url).apply {
                            addCategory(Intent.CATEGORY_BROWSABLE)
                        }
                        startActivity(browserIntent)
                        true
                    } catch (_: Exception) {
                        true
                    }
                }
                return true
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

        NotificationEvents.register(pendingUpdateListener)

        val initialAppLinkUrl = extractInternalAuthRouteFromIntent(intent)
        if (initialAppLinkUrl != null) {
            intent?.data = null
            webView.loadUrl(initialAppLinkUrl)
        } else {
            webView.loadUrl("https://$APP_HOST/app")
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val routedUrl = extractInternalAuthRouteFromIntent(intent) ?: return
        intent.data = null
        if (::webView.isInitialized) {
            webView.post {
                webView.loadUrl(routedUrl)
            }
        }
    }

    override fun onResume() {
        super.onResume()
        // Notify web layer so revoked/granted permission status & background drafts refresh immediately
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
        NotificationEvents.unregister(pendingUpdateListener)
        if (::webView.isInitialized) {
            webView.removeJavascriptInterface("PaisaBachaoAndroid")
            webView.destroy()
        }
        super.onDestroy()
    }

    /**
     * Strictly validates incoming verified HTTPS App Links and translates ONLY the route,
     * query, and fragment into the local bundled SPA route (never loading untrusted hosts).
     */
    private fun extractInternalAuthRouteFromIntent(intent: Intent?): String? {
        if (intent == null || intent.action != Intent.ACTION_VIEW) return null
        val uri = intent.data ?: return null
        if (uri.scheme?.lowercase() != "https") return null
        val host = uri.host?.lowercase() ?: return null
        if (host != BuildConfig.APP_LINK_HOST.lowercase()) return null

        val path = uri.path ?: return null
        if (path != "/auth/callback" && path != "/reset-password") return null

        val query = uri.encodedQuery?.let { "?$it" }.orEmpty()
        val fragment = uri.encodedFragment?.let { "#$it" }.orEmpty()
        return "https://$APP_HOST$path$query$fragment"
    }

    companion object {
        private const val APP_HOST = "appassets.androidplatform.net"
    }
}
