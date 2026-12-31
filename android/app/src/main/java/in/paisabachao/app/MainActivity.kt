package `in`.paisabachao.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.Locale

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
    @Volatile private var voiceSessionId: Int = 0
    private var tts: TextToSpeech? = null
    private var ttsReady: Boolean = false

    private val micPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            beginSpeechRecognitionOnUiThread(pendingVoiceLocale)
        } else {
            dispatchVoiceResult(ok = false, transcript = null, error = "Microphone permission denied. You can type your entry below.")
        }
    }

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        val systemEnabled = AppNotificationManager.areSystemNotificationsEnabled(this)
        if (granted && systemEnabled) {
            AppNotificationManager.ensureChannels(this)
            AppNotificationManager.scheduleNextBillAlarm(this)
        }
        dispatchNotificationPermissionResult(granted = granted, systemEnabled = systemEnabled)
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
        val isDarkMode =
            (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = if (isDarkMode) {
                SystemBarStyle.dark(Color.TRANSPARENT)
            } else {
                SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
            },
        )
        super.onCreate(savedInstanceState)
        store = SuggestionStore(this)
        AppNotificationManager.ensureChannels(this)

        val isDebuggable = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        WebView.setWebContentsDebuggingEnabled(isDebuggable)

        val statusBarBg = ContextCompat.getColor(this, R.color.pb_status_bar_bg)
        val navBarBg = ContextCompat.getColor(this, R.color.pb_nav_bar_bg)

        val rootLayout = FrameLayout(this).apply {
            setBackgroundColor(navBarBg)
        }
        val contentContainer = FrameLayout(this).apply {
            setBackgroundColor(navBarBg)
        }
        webView = WebView(this)
        contentContainer.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )
        val statusBarScrim = View(this).apply {
            setBackgroundColor(statusBarBg)
        }
        val navBarScrim = View(this).apply {
            setBackgroundColor(navBarBg)
        }
        rootLayout.addView(
            contentContainer,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )
        rootLayout.addView(
            statusBarScrim,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                Gravity.TOP,
            ),
        )
        rootLayout.addView(
            navBarScrim,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                Gravity.BOTTOM,
            ),
        )
        setContentView(rootLayout)

        WindowCompat.getInsetsController(window, rootLayout).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = !isDarkMode
        }

        // Android 15/16 edge-to-edge: pad WebView strictly for system bars, display cutouts,
        // and IME keyboard height, and consume insets so CSS env(safe-area-inset-*) never double-pads.
        ViewCompat.setOnApplyWindowInsetsListener(rootLayout) { _, windowInsets ->
            val bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            val ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
            val imeVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime())
            val bottomInset = maxOf(bars.bottom, ime.bottom)

            contentContainer.setPadding(bars.left, bars.top, bars.right, bottomInset)

            val statusLp = statusBarScrim.layoutParams as FrameLayout.LayoutParams
            if (statusLp.height != bars.top) {
                statusLp.height = bars.top
                statusBarScrim.layoutParams = statusLp
            }
            val navScrimHeight = if (imeVisible) 0 else bars.bottom
            val navLp = navBarScrim.layoutParams as FrameLayout.LayoutParams
            if (navLp.height != navScrimHeight) {
                navLp.height = navScrimHeight
                navBarScrim.layoutParams = navLp
            }

            WindowInsetsCompat.CONSUMED
        }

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
                onSpeakText = { text, localeTag -> speakConfirmationText(text, localeTag) },
                onStopSpeaking = { stopSpeakingInternal() },
                onRequestNotificationPermission = { requestNotificationPermissionFromBridge() },
            ),
            "PaisaBachaoAndroid",
        )

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                val url = request.url
                val decision = LocalAssetRouter.resolve(
                    scheme = url.scheme,
                    authority = url.authority,
                    rawPath = url.path,
                    method = request.method,
                    isForMainFrame = request.isForMainFrame,
                )
                return when (decision) {
                    LocalAssetRouter.RouteDecision.PassThrough -> null
                    LocalAssetRouter.RouteDecision.NotFound -> notFoundResponse()
                    is LocalAssetRouter.RouteDecision.ServeAsset -> {
                        val response = assetLoader.shouldInterceptRequest(
                            Uri.parse("https://$APP_HOST${decision.assetPath}"),
                        )
                        if (LocalAssetRouter.isUsableResponse(response != null, response?.data != null)) {
                            response
                        } else {
                            notFoundResponse()
                        }
                    }
                }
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
            extractInternalAuthRouteFromIntent(intent)
                ?: extractNotificationRouteFromIntent(intent)
                ?: extractShortcutRouteFromIntent(intent)
        if (initialAppLinkUrl != null) {
            intent?.data = null
            intent?.removeExtra(AppNotificationManager.EXTRA_TARGET_ROUTE)
            webView.loadUrl(initialAppLinkUrl)
        } else {
            webView.loadUrl("https://$APP_HOST/app")
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val routedUrl =
            extractInternalAuthRouteFromIntent(intent)
                ?: extractNotificationRouteFromIntent(intent)
                ?: extractShortcutRouteFromIntent(intent)
                ?: return
        intent.data = null
        intent.removeExtra(AppNotificationManager.EXTRA_TARGET_ROUTE)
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
        stopSpeakingInternal()
        try {
            tts?.shutdown()
        } catch (_: Exception) {
            // ignore TTS shutdown errors
        }
        tts = null
        ttsReady = false
        if (::webView.isInitialized) {
            webView.removeJavascriptInterface("PaisaBachaoAndroid")
            webView.destroy()
        }
        super.onDestroy()
    }

    private fun stopSpeakingInternal() {
        try {
            tts?.stop()
        } catch (_: Exception) {
            // ignore TTS stop errors
        }
    }

    private fun speakConfirmationText(text: String, localeTag: String): Boolean {
        val clean = text.trim()
        if (clean.isEmpty()) return false
        // Stop recognition first so the app never listens to its own spoken confirmation
        stopSpeechRecognition()
        runOnUiThread {
            try {
                if (tts == null) {
                    tts = TextToSpeech(this) { status ->
                        ttsReady = status == TextToSpeech.SUCCESS
                        if (ttsReady) {
                            try {
                                tts?.language = Locale.forLanguageTag(localeTag.ifBlank { "en-IN" })
                                tts?.speak(clean, TextToSpeech.QUEUE_FLUSH, null, "pb-voice-confirm")
                            } catch (_: Exception) {
                                // ignore TTS speak errors
                            }
                        }
                    }
                } else if (ttsReady) {
                    tts?.language = Locale.forLanguageTag(localeTag.ifBlank { "en-IN" })
                    tts?.speak(clean, TextToSpeech.QUEUE_FLUSH, null, "pb-voice-confirm")
                }
            } catch (_: Exception) {
                // ignore TTS init errors
            }
        }
        return true
    }

    private fun requestAndStartVoice(localeTag: String): Boolean {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) return false
        pendingVoiceLocale = localeTag.ifBlank { "en-IN" }
        stopSpeakingInternal()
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
        stopSpeakingInternal()
        stopSpeechRecognition()
        val sessionToken = ++voiceSessionId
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
                    if (sessionToken != voiceSessionId) return
                    val msg = when (error) {
                        SpeechRecognizer.ERROR_NO_MATCH,
                        SpeechRecognizer.ERROR_SPEECH_TIMEOUT,
                        -> "No speech detected. Please tap and speak clearly."
                        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Microphone permission required."
                        else -> "Speech recognition error. Try typing below."
                    }
                    dispatchVoiceResult(ok = false, transcript = null, error = msg)
                    destroyRecognizerIfCurrent(sessionToken)
                }

                override fun onResults(results: Bundle?) {
                    if (sessionToken != voiceSessionId) return
                    val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    val cleanMatches = matches
                        ?.map { it.trim() }
                        ?.filter { it.isNotEmpty() }
                        ?.distinct()
                        ?.take(5)
                        .orEmpty()
                    val top = cleanMatches.firstOrNull().orEmpty()
                    if (top.isNotEmpty()) {
                        dispatchVoiceResult(ok = true, transcript = top, error = null, alternatives = cleanMatches)
                    } else {
                        dispatchVoiceResult(ok = false, transcript = null, error = "No speech detected.")
                    }
                    destroyRecognizerIfCurrent(sessionToken)
                }

                override fun onPartialResults(partialResults: Bundle?) {}
                override fun onEvent(eventType: Int, params: Bundle?) {}
            })

            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, localeTag)
                putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
            }
            recognizer.startListening(intent)
        } catch (_: Exception) {
            if (sessionToken == voiceSessionId) {
                dispatchVoiceResult(ok = false, transcript = null, error = "Could not start voice recognition.")
            }
        }
    }

    private fun destroyRecognizerIfCurrent(sessionToken: Int) {
        if (sessionToken != voiceSessionId) return
        voiceSessionId += 1
        try {
            speechRecognizer?.stopListening()
            speechRecognizer?.cancel()
            speechRecognizer?.destroy()
        } catch (_: Exception) {
            // ignore cleanup errors
        }
        speechRecognizer = null
    }

    private fun stopSpeechRecognition() {
        voiceSessionId += 1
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

    private fun dispatchVoiceResult(
        ok: Boolean,
        transcript: String?,
        error: String?,
        alternatives: List<String> = emptyList(),
    ) {
        if (!::webView.isInitialized) return
        val payload = JSONObject().apply {
            put("ok", ok)
            if (transcript != null) put("transcript", transcript)
            if (alternatives.isNotEmpty()) put("alternatives", JSONArray(alternatives))
            if (error != null) put("error", error)
        }.toString()
        webView.post {
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('paisabachao-android-voice-result', { detail: $payload }));",
                null,
            )
        }
    }

    private fun requestNotificationPermissionFromBridge(): Boolean {
        runOnUiThread {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                val granted = ContextCompat.checkSelfPermission(
                    this,
                    Manifest.permission.POST_NOTIFICATIONS,
                ) == PackageManager.PERMISSION_GRANTED
                val systemEnabled = AppNotificationManager.areSystemNotificationsEnabled(this)
                if (granted) {
                    if (systemEnabled) {
                        AppNotificationManager.ensureChannels(this)
                        AppNotificationManager.scheduleNextBillAlarm(this)
                    }
                    dispatchNotificationPermissionResult(granted = true, systemEnabled = systemEnabled)
                } else {
                    notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                }
            } else {
                val systemEnabled = AppNotificationManager.areSystemNotificationsEnabled(this)
                if (systemEnabled) {
                    AppNotificationManager.ensureChannels(this)
                    AppNotificationManager.scheduleNextBillAlarm(this)
                }
                dispatchNotificationPermissionResult(granted = true, systemEnabled = systemEnabled)
            }
        }
        return true
    }

    private fun dispatchNotificationPermissionResult(granted: Boolean, systemEnabled: Boolean) {
        if (!::webView.isInitialized) return
        val payload = JSONObject().apply {
            put("granted", granted)
            put("systemNotificationsEnabled", systemEnabled)
        }.toString()
        webView.post {
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('paisabachao-android-notif-permission', { detail: $payload }));",
                null,
            )
        }
    }

    private fun extractNotificationRouteFromIntent(intent: Intent?): String? {
        if (intent == null || !intent.hasExtra(AppNotificationManager.EXTRA_TARGET_ROUTE)) return null
        val raw = intent.getStringExtra(AppNotificationManager.EXTRA_TARGET_ROUTE) ?: return null
        val safePath = BillReminderScheduler.sanitizeAppRoute(raw)
        return "https://$APP_HOST$safePath"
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

    private fun notFoundResponse(): WebResourceResponse =
        WebResourceResponse(
            "text/plain",
            "UTF-8",
            404,
            "Not Found",
            emptyMap(),
            ByteArrayInputStream(ByteArray(0)),
        )

    companion object {
        private const val APP_HOST = LocalAssetRouter.APP_HOST
    }
}
