package `in`.paisabachao.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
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
    private var speechRecognizer: SpeechRecognizer? = null
    private var pendingVoiceLocale: String = "en-IN"

    private val micPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            beginSpeechRecognitionOnUiThread(pendingVoiceLocale)
        } else {
            dispatchVoiceResult(ok = false, transcript = null, error = "Microphone permission denied. You can type your entry below.")
        }
    }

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

        webView.addJavascriptInterface(
            PaisaBachaoBridge(
                this,
                store,
                isVoiceAvailable = { SpeechRecognizer.isRecognitionAvailable(this) },
                onStartVoice = { localeTag -> requestAndStartVoice(localeTag) },
                onStopVoice = { stopSpeechRecognition() },
            ),
            "PaisaBachaoAndroid",
        )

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

        val initialAppLinkUrl =
            extractInternalAuthRouteFromIntent(intent) ?: extractShortcutRouteFromIntent(intent)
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
        val routedUrl =
            extractInternalAuthRouteFromIntent(intent) ?: extractShortcutRouteFromIntent(intent) ?: return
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
        stopSpeechRecognition()
        if (::webView.isInitialized) {
            webView.removeJavascriptInterface("PaisaBachaoAndroid")
            webView.destroy()
        }
        super.onDestroy()
    }

    private fun requestAndStartVoice(localeTag: String): Boolean {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) return false
        pendingVoiceLocale = localeTag.ifBlank { "en-IN" }
        runOnUiThread {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.RECORD_AUDIO,
            ) == PackageManager.PERMISSION_GRANTED
            if (granted) {
                beginSpeechRecognitionOnUiThread(pendingVoiceLocale)
            } else {
                micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
            }
        }
        return true
    }

    private fun beginSpeechRecognitionOnUiThread(localeTag: String) {
        stopSpeechRecognition()
        try {
            val recognizer = SpeechRecognizer.createSpeechRecognizer(this)
            speechRecognizer = recognizer
            recognizer.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onError(error: Int) {
                    val msg = when (error) {
                        SpeechRecognizer.ERROR_NO_MATCH,
                        SpeechRecognizer.ERROR_SPEECH_TIMEOUT,
                        -> "No speech detected. Please tap and speak clearly."
                        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Microphone permission required."
                        else -> "Speech recognition error. Try typing below."
                    }
                    dispatchVoiceResult(ok = false, transcript = null, error = msg)
                    stopSpeechRecognition()
                }

                override fun onResults(results: Bundle?) {
                    val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    val top = matches?.firstOrNull()?.trim().orEmpty()
                    if (top.isNotEmpty()) {
                        dispatchVoiceResult(ok = true, transcript = top, error = null)
                    } else {
                        dispatchVoiceResult(ok = false, transcript = null, error = "No speech detected.")
                    }
                    stopSpeechRecognition()
                }

                override fun onPartialResults(partialResults: Bundle?) {}
                override fun onEvent(eventType: Int, params: Bundle?) {}
            })

            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, localeTag)
                putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            }
            recognizer.startListening(intent)
        } catch (_: Exception) {
            dispatchVoiceResult(ok = false, transcript = null, error = "Could not start voice recognition.")
        }
    }

    private fun stopSpeechRecognition() {
        runOnUiThread {
            try {
                speechRecognizer?.stopListening()
                speechRecognizer?.cancel()
                speechRecognizer?.destroy()
            } catch (_: Exception) {
                // ignore cleanup errors
            }
            speechRecognizer = null
        }
    }

    private fun dispatchVoiceResult(ok: Boolean, transcript: String?, error: String?) {
        if (!::webView.isInitialized) return
        val payload = JSONObject().apply {
            put("ok", ok)
            if (transcript != null) put("transcript", transcript)
            if (error != null) put("error", error)
        }.toString()
        webView.post {
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('paisabachao-android-voice-result', { detail: $payload }));",
                null,
            )
        }
    }

    private fun extractShortcutRouteFromIntent(intent: Intent?): String? {
        if (intent == null || intent.action != Intent.ACTION_VIEW) return null
        val uri = intent.data ?: return null
        if (uri.scheme?.lowercase() != "paisabachao" || uri.host?.lowercase() != "shortcut") return null
        val action = uri.getQueryParameter("action") ?: return null
        if (action != "voice" && action != "add") return null
        return "https://$APP_HOST/app?action=$action"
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
