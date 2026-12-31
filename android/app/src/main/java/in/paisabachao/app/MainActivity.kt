package `in`.paisabachao.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.IntentSender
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
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialInterruptedException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.GetCredentialUnsupportedException
import androidx.credentials.exceptions.NoCredentialException
import androidx.lifecycle.lifecycleScope
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import com.google.android.play.core.appupdate.AppUpdateInfo
import com.google.android.play.core.appupdate.AppUpdateManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.InstallException
import com.google.android.play.core.install.InstallStateUpdatedListener
import com.google.android.play.core.install.model.ActivityResult as PlayUpdateActivityResult
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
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
    private val credentialManager: CredentialManager by lazy { CredentialManager.create(this) }
    private var activeGoogleSignInRequestId: String? = null
    private val appUpdateManager: AppUpdateManager by lazy { AppUpdateManagerFactory.create(this) }
    private var cachedAppUpdateInfo: AppUpdateInfo? = null
    private var activeUpdateReplyProxy: JavaScriptReplyProxy? = null
    private var updateListenerRegistered: Boolean = false
    private var currentUpdateState: String = NativeAppUpdateHelper.STATE_IDLE
    private var currentAvailableVersionCode: Int? = null
    private var currentBytesDownloaded: Long = 0L
    private var currentTotalBytes: Long = 0L
    private var currentDownloadPercent: Int? = null
    private var currentUpdateMessage: String = ""
    private var speechRecognizer: SpeechRecognizer? = null

    private val appUpdateLauncher = registerForActivityResult(
        ActivityResultContracts.StartIntentSenderForResult(),
    ) { result ->
        when (result.resultCode) {
            Activity.RESULT_OK -> {
                updateAppUpdateSnapshot(
                    state = NativeAppUpdateHelper.STATE_DOWNLOADING,
                    downloadPercent = 0,
                    message = "Downloading update in background...",
                )
            }

            Activity.RESULT_CANCELED -> {
                updateAppUpdateSnapshot(
                    state = NativeAppUpdateHelper.STATE_CANCELLED,
                    downloadPercent = null,
                    message = "Update cancelled. You can update anytime from Settings.",
                )
            }

            PlayUpdateActivityResult.RESULT_IN_APP_UPDATE_FAILED -> {
                updateAppUpdateSnapshot(
                    state = NativeAppUpdateHelper.STATE_ERROR,
                    downloadPercent = null,
                    message = "Could not start the update. Please tap Retry.",
                )
            }
        }
    }

    private val installStateUpdatedListener = InstallStateUpdatedListener { installState ->
        val mapped = NativeAppUpdateHelper.mapInstallState(
            statusCode = installState.installStatus(),
            bytesDownloaded = installState.bytesDownloaded(),
            totalBytes = installState.totalBytesToDownload(),
            installErrorCode = installState.installErrorCode(),
        )
        currentBytesDownloaded = installState.bytesDownloaded()
        currentTotalBytes = installState.totalBytesToDownload()
        updateAppUpdateSnapshot(
            state = mapped.state,
            downloadPercent = mapped.downloadPercent,
            message = mapped.message,
        )
    }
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
                isNativeGoogleAuthAvailable = {
                    WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                },
                isNativeGoogleAuthConfigured = {
                    NativeGoogleAuthHelper.isValidGoogleWebClientId(BuildConfig.GOOGLE_WEB_CLIENT_ID)
                },
                isNativeAppUpdateAvailable = {
                    WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                },
            ),
            "PaisaBachaoAndroid",
        )

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(
                webView,
                NativeGoogleAuthHelper.AUTH_BRIDGE_NAME,
                setOf(NativeGoogleAuthHelper.APP_ORIGIN),
            ) { _, message, sourceOrigin, isMainFrame, replyProxy ->
                if (message.type != WebMessageCompat.TYPE_STRING) return@addWebMessageListener
                handleAuthBridgeMessage(
                    rawMessage = message.data,
                    sourceOrigin = sourceOrigin.toString(),
                    isMainFrame = isMainFrame,
                    replyProxy = replyProxy,
                )
            }

            WebViewCompat.addWebMessageListener(
                webView,
                NativeAppUpdateHelper.UPDATE_BRIDGE_NAME,
                setOf(NativeAppUpdateHelper.APP_ORIGIN),
            ) { _, message, sourceOrigin, isMainFrame, replyProxy ->
                if (message.type != WebMessageCompat.TYPE_STRING) return@addWebMessageListener
                handleUpdateBridgeMessage(
                    rawMessage = message.data,
                    sourceOrigin = sourceOrigin.toString(),
                    isMainFrame = isMainFrame,
                    replyProxy = replyProxy,
                )
            }
        }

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
        refreshDownloadedUpdateStateIfPlayInstall()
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
        unregisterInstallStateListenerIfNeeded()
        activeUpdateReplyProxy = null
        cachedAppUpdateInfo = null
        stopSpeechRecognition()
        stopSpeakingInternal()
        try {
            tts?.shutdown()
        } catch (_: Exception) {
            // ignore TTS shutdown errors
        }
        tts = null
        ttsReady = false
        activeGoogleSignInRequestId = null
        if (::webView.isInitialized) {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                try {
                    WebViewCompat.removeWebMessageListener(
                        webView,
                        NativeGoogleAuthHelper.AUTH_BRIDGE_NAME,
                    )
                } catch (_: Exception) {
                    // ignore cleanup errors
                }
                try {
                    WebViewCompat.removeWebMessageListener(
                        webView,
                        NativeAppUpdateHelper.UPDATE_BRIDGE_NAME,
                    )
                } catch (_: Exception) {
                    // ignore cleanup errors
                }
            }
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

    private fun handleAuthBridgeMessage(
        rawMessage: String?,
        sourceOrigin: String?,
        isMainFrame: Boolean,
        replyProxy: JavaScriptReplyProxy,
    ) {
        if (!NativeGoogleAuthHelper.isAllowedAuthBridgeOrigin(sourceOrigin, isMainFrame)) {
            return
        }
        val payload = rawMessage ?: return
        if (payload.length > NativeGoogleAuthHelper.MAX_BRIDGE_PAYLOAD_LENGTH) return

        val parsed = try {
            JSONObject(payload)
        } catch (_: Exception) {
            return
        }
        val type = parsed.optString("type").trim()
        val requestId = parsed.optString("requestId").trim()
        if (!NativeGoogleAuthHelper.validateBridgeRequest(type, requestId)) return

        when (type) {
            NativeGoogleAuthHelper.TYPE_PING -> {
                postAuthBridgeReply(
                    replyProxy,
                    JSONObject().apply {
                        put("type", "ping_result")
                        put("requestId", requestId)
                        put("available", true)
                        put(
                            "configured",
                            NativeGoogleAuthHelper.isValidGoogleWebClientId(
                                BuildConfig.GOOGLE_WEB_CLIENT_ID,
                            ),
                        )
                        put("version", 1)
                    },
                )
            }

            NativeGoogleAuthHelper.TYPE_GOOGLE_SIGN_IN -> {
                startNativeGoogleSignIn(requestId, replyProxy)
            }

            NativeGoogleAuthHelper.TYPE_GOOGLE_SIGN_OUT -> {
                clearNativeGoogleCredentials(requestId, replyProxy)
            }
        }
    }

    private fun startNativeGoogleSignIn(
        requestId: String,
        replyProxy: JavaScriptReplyProxy,
    ) {
        if (activeGoogleSignInRequestId != null) {
            postAuthBridgeReply(
                replyProxy,
                JSONObject().apply {
                    put("type", "google_sign_in_result")
                    put("requestId", requestId)
                    put("status", "busy")
                    put("code", "in_progress")
                    put("message", "Google sign-in is already open. Please finish or cancel it first.")
                },
            )
            return
        }

        val serverClientId = BuildConfig.GOOGLE_WEB_CLIENT_ID.trim()
        if (!NativeGoogleAuthHelper.isValidGoogleWebClientId(serverClientId)) {
            postAuthBridgeReply(
                replyProxy,
                JSONObject().apply {
                    put("type", "google_sign_in_result")
                    put("requestId", requestId)
                    put("status", "error")
                    put("code", "not_configured")
                    put(
                        "message",
                        "Native Google sign-in is not configured for this build yet. Please use Email sign-in or Guest Mode.",
                    )
                },
            )
            return
        }

        activeGoogleSignInRequestId = requestId
        val noncePair = NativeGoogleAuthHelper.generateNoncePair()
        val googleSignInOption = GetSignInWithGoogleOption.Builder(serverClientId)
            .setNonce(noncePair.hashedNonce)
            .build()
        val credentialRequest = GetCredentialRequest.Builder()
            .addCredentialOption(googleSignInOption)
            .build()

        lifecycleScope.launch {
            try {
                val response = credentialManager.getCredential(
                    context = this@MainActivity,
                    request = credentialRequest,
                )
                val credential = response.credential
                if (credential !is CustomCredential ||
                    credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                ) {
                    val mapped = NativeGoogleAuthHelper.mapCredentialError(
                        isCancellation = false,
                        isNoCredential = false,
                        isUnsupported = false,
                        isProviderConfigError = false,
                        isInterrupted = false,
                        isTokenParseError = true,
                    )
                    postAuthBridgeError(replyProxy, requestId, mapped)
                    return@launch
                }

                val googleIdTokenCredential = GoogleIdTokenCredential.createFrom(credential.data)
                val idToken = googleIdTokenCredential.idToken.trim()
                if (idToken.isEmpty()) {
                    val mapped = NativeGoogleAuthHelper.mapCredentialError(
                        isCancellation = false,
                        isNoCredential = false,
                        isUnsupported = false,
                        isProviderConfigError = false,
                        isInterrupted = false,
                        isTokenParseError = true,
                    )
                    postAuthBridgeError(replyProxy, requestId, mapped)
                    return@launch
                }

                // Never log idToken or rawNonce; deliver strictly via origin-restricted WebMessageListener.
                postAuthBridgeReply(
                    replyProxy,
                    JSONObject().apply {
                        put("type", "google_sign_in_result")
                        put("requestId", requestId)
                        put("status", "success")
                        put("idToken", idToken)
                        put("nonce", noncePair.rawNonce)
                    },
                )
            } catch (e: CancellationException) {
                throw e
            } catch (e: GoogleIdTokenParsingException) {
                val mapped = NativeGoogleAuthHelper.mapCredentialError(
                    isCancellation = false,
                    isNoCredential = false,
                    isUnsupported = false,
                    isProviderConfigError = false,
                    isInterrupted = false,
                    isTokenParseError = true,
                    rawMessage = e.message,
                )
                postAuthBridgeError(replyProxy, requestId, mapped)
            } catch (e: GetCredentialCancellationException) {
                val mapped = NativeGoogleAuthHelper.mapCredentialError(
                    isCancellation = true,
                    isNoCredential = false,
                    isUnsupported = false,
                    isProviderConfigError = false,
                    isInterrupted = false,
                    isTokenParseError = false,
                    errorType = e.type,
                    rawMessage = e.errorMessage?.toString(),
                )
                postAuthBridgeError(replyProxy, requestId, mapped)
            } catch (e: NoCredentialException) {
                val mapped = NativeGoogleAuthHelper.mapCredentialError(
                    isCancellation = false,
                    isNoCredential = true,
                    isUnsupported = false,
                    isProviderConfigError = false,
                    isInterrupted = false,
                    isTokenParseError = false,
                    errorType = e.type,
                    rawMessage = e.errorMessage?.toString(),
                )
                postAuthBridgeError(replyProxy, requestId, mapped)
            } catch (e: GetCredentialUnsupportedException) {
                val mapped = NativeGoogleAuthHelper.mapCredentialError(
                    isCancellation = false,
                    isNoCredential = false,
                    isUnsupported = true,
                    isProviderConfigError = false,
                    isInterrupted = false,
                    isTokenParseError = false,
                    errorType = e.type,
                    rawMessage = e.errorMessage?.toString(),
                )
                postAuthBridgeError(replyProxy, requestId, mapped)
            } catch (e: GetCredentialProviderConfigurationException) {
                val mapped = NativeGoogleAuthHelper.mapCredentialError(
                    isCancellation = false,
                    isNoCredential = false,
                    isUnsupported = false,
                    isProviderConfigError = true,
                    isInterrupted = false,
                    isTokenParseError = false,
                    errorType = e.type,
                    rawMessage = e.errorMessage?.toString(),
                )
                postAuthBridgeError(replyProxy, requestId, mapped)
            } catch (e: GetCredentialInterruptedException) {
                val mapped = NativeGoogleAuthHelper.mapCredentialError(
                    isCancellation = false,
                    isNoCredential = false,
                    isUnsupported = false,
                    isProviderConfigError = false,
                    isInterrupted = true,
                    isTokenParseError = false,
                    errorType = e.type,
                    rawMessage = e.errorMessage?.toString(),
                )
                postAuthBridgeError(replyProxy, requestId, mapped)
            } catch (e: GetCredentialException) {
                val mapped = NativeGoogleAuthHelper.mapCredentialError(
                    isCancellation = false,
                    isNoCredential = false,
                    isUnsupported = false,
                    isProviderConfigError = false,
                    isInterrupted = false,
                    isTokenParseError = false,
                    errorType = e.type,
                    rawMessage = e.errorMessage?.toString(),
                )
                postAuthBridgeError(replyProxy, requestId, mapped)
            } catch (e: Exception) {
                val mapped = NativeGoogleAuthHelper.mapCredentialError(
                    isCancellation = false,
                    isNoCredential = false,
                    isUnsupported = false,
                    isProviderConfigError = false,
                    isInterrupted = false,
                    isTokenParseError = false,
                    rawMessage = e.message,
                )
                postAuthBridgeError(replyProxy, requestId, mapped)
            } finally {
                if (activeGoogleSignInRequestId == requestId) {
                    activeGoogleSignInRequestId = null
                }
            }
        }
    }

    private fun clearNativeGoogleCredentials(
        requestId: String,
        replyProxy: JavaScriptReplyProxy,
    ) {
        lifecycleScope.launch {
            var ok = true
            try {
                credentialManager.clearCredentialState(ClearCredentialStateRequest())
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                ok = false
            }
            postAuthBridgeReply(
                replyProxy,
                JSONObject().apply {
                    put("type", "google_sign_out_result")
                    put("requestId", requestId)
                    put("status", if (ok) "success" else "error")
                },
            )
        }
    }

    private fun postAuthBridgeError(
        replyProxy: JavaScriptReplyProxy,
        requestId: String,
        mapped: NativeGoogleAuthHelper.MappedAuthError,
    ) {
        postAuthBridgeReply(
            replyProxy,
            JSONObject().apply {
                put("type", "google_sign_in_result")
                put("requestId", requestId)
                put("status", mapped.status)
                put("code", mapped.code)
                put("message", mapped.message)
            },
        )
    }

    private fun postAuthBridgeReply(
        replyProxy: JavaScriptReplyProxy,
        payload: JSONObject,
    ) {
        if (!::webView.isInitialized || isDestroyed || isFinishing) return
        if (!NativeGoogleAuthHelper.isAppOriginUrl(webView.url)) return
        try {
            replyProxy.postMessage(payload.toString())
        } catch (_: Exception) {
            // ignore stale reply proxy errors if WebView navigated or closed
        }
    }

    private fun isInstalledFromPlayStore(): Boolean {
        return try {
            val installer = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                packageManager.getInstallSourceInfo(packageName).installingPackageName
            } else {
                @Suppress("DEPRECATION")
                packageManager.getInstallerPackageName(packageName)
            }
            NativeAppUpdateHelper.isPlayStoreInstaller(installer)
        } catch (_: Exception) {
            false
        }
    }

    private fun getInstallSource(): String {
        val installer = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                packageManager.getInstallSourceInfo(packageName).installingPackageName
            } else {
                @Suppress("DEPRECATION")
                packageManager.getInstallerPackageName(packageName)
            }
        } catch (_: Exception) {
            null
        }
        return NativeAppUpdateHelper.resolveInstallSource(installer)
    }

    private fun ensureInstallStateListenerRegistered() {
        if (updateListenerRegistered) return
        try {
            appUpdateManager.registerListener(installStateUpdatedListener)
            updateListenerRegistered = true
        } catch (_: Exception) {
            // ignore if Play Services is unavailable
        }
    }

    private fun unregisterInstallStateListenerIfNeeded() {
        if (!updateListenerRegistered) return
        try {
            appUpdateManager.unregisterListener(installStateUpdatedListener)
        } catch (_: Exception) {
            // ignore cleanup errors
        }
        updateListenerRegistered = false
    }

    private fun refreshDownloadedUpdateStateIfPlayInstall() {
        if (!isInstalledFromPlayStore()) return
        try {
            appUpdateManager.appUpdateInfo
                .addOnSuccessListener { info ->
                    cachedAppUpdateInfo = info
                    if (info.installStatus() == InstallStatus.DOWNLOADED) {
                        currentAvailableVersionCode = info.availableVersionCode()
                        updateAppUpdateSnapshot(
                            state = NativeAppUpdateHelper.STATE_DOWNLOADED,
                            downloadPercent = 100,
                            message = "Update downloaded. Save any open entry, then tap Restart to update.",
                        )
                    } else if (info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE &&
                        info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE) &&
                        currentUpdateState == NativeAppUpdateHelper.STATE_IDLE
                    ) {
                        currentAvailableVersionCode = info.availableVersionCode()
                    }
                }
                .addOnFailureListener {
                    // Silent on resume; never interrupt expense entry or voice save.
                }
        } catch (_: Exception) {
            // ignore on devices without Play Store
        }
    }

    private fun buildUpdateStatusPayload(
        type: String,
        requestId: String? = null,
    ): JSONObject = JSONObject().apply {
        put("type", type)
        if (!requestId.isNullOrEmpty()) put("requestId", requestId)
        put("versionName", BuildConfig.VERSION_NAME)
        put("versionCode", BuildConfig.VERSION_CODE)
        put("installSource", getInstallSource())
        put("state", currentUpdateState)
        if (currentAvailableVersionCode != null) {
            put("availableVersionCode", currentAvailableVersionCode)
        }
        put("bytesDownloaded", currentBytesDownloaded)
        put("totalBytes", currentTotalBytes)
        if (currentDownloadPercent != null) {
            put("downloadPercent", currentDownloadPercent)
        }
        put("message", currentUpdateMessage)
    }

    private fun updateAppUpdateSnapshot(
        state: String,
        downloadPercent: Int?,
        message: String,
        requestId: String? = null,
        replyProxy: JavaScriptReplyProxy? = activeUpdateReplyProxy,
    ) {
        currentUpdateState = state
        currentDownloadPercent = downloadPercent
        currentUpdateMessage = message
        val target = replyProxy ?: return
        postAuthBridgeReply(
            target,
            buildUpdateStatusPayload(
                type = if (requestId != null) "update_result" else "update_state",
                requestId = requestId,
            ),
        )
    }

    private fun handleUpdateBridgeMessage(
        rawMessage: String?,
        sourceOrigin: String?,
        isMainFrame: Boolean,
        replyProxy: JavaScriptReplyProxy,
    ) {
        if (!NativeAppUpdateHelper.isAllowedUpdateBridgeOrigin(sourceOrigin, isMainFrame)) {
            return
        }
        val payload = rawMessage ?: return
        if (payload.length > NativeAppUpdateHelper.MAX_BRIDGE_PAYLOAD_LENGTH) return

        val parsed = try {
            JSONObject(payload)
        } catch (_: Exception) {
            return
        }
        val type = parsed.optString("type").trim()
        val requestId = parsed.optString("requestId").trim()
        if (!NativeAppUpdateHelper.validateUpdateRequest(type, requestId)) return

        activeUpdateReplyProxy = replyProxy

        when (type) {
            NativeAppUpdateHelper.TYPE_GET_STATUS -> {
                if (getInstallSource() != NativeAppUpdateHelper.SOURCE_PLAY_STORE &&
                    currentUpdateState == NativeAppUpdateHelper.STATE_IDLE
                ) {
                    currentUpdateState = NativeAppUpdateHelper.STATE_UNAVAILABLE_SIDELOADED
                    currentUpdateMessage = NativeAppUpdateHelper.SIDELOADED_QA_MESSAGE
                }
                postAuthBridgeReply(
                    replyProxy,
                    buildUpdateStatusPayload(type = "update_result", requestId = requestId),
                )
            }

            NativeAppUpdateHelper.TYPE_CHECK_FOR_UPDATE -> {
                checkForPlayUpdate(requestId, replyProxy)
            }

            NativeAppUpdateHelper.TYPE_START_FLEXIBLE_UPDATE -> {
                startFlexiblePlayUpdate(requestId, replyProxy)
            }

            NativeAppUpdateHelper.TYPE_COMPLETE_UPDATE -> {
                completeFlexiblePlayUpdate(requestId, replyProxy)
            }
        }
    }

    private fun checkForPlayUpdate(
        requestId: String,
        replyProxy: JavaScriptReplyProxy,
    ) {
        if (!isInstalledFromPlayStore()) {
            currentAvailableVersionCode = null
            updateAppUpdateSnapshot(
                state = NativeAppUpdateHelper.STATE_UNAVAILABLE_SIDELOADED,
                downloadPercent = null,
                message = NativeAppUpdateHelper.SIDELOADED_QA_MESSAGE,
                requestId = requestId,
                replyProxy = replyProxy,
            )
            return
        }

        ensureInstallStateListenerRegistered()
        updateAppUpdateSnapshot(
            state = NativeAppUpdateHelper.STATE_CHECKING,
            downloadPercent = null,
            message = "Checking Google Play for updates...",
            replyProxy = replyProxy,
        )

        try {
            appUpdateManager.appUpdateInfo
                .addOnSuccessListener { info ->
                    cachedAppUpdateInfo = info
                    when {
                        info.installStatus() == InstallStatus.DOWNLOADED -> {
                            currentAvailableVersionCode = info.availableVersionCode()
                            updateAppUpdateSnapshot(
                                state = NativeAppUpdateHelper.STATE_DOWNLOADED,
                                downloadPercent = 100,
                                message = "Update downloaded. Save any open entry, then tap Restart to update.",
                                requestId = requestId,
                                replyProxy = replyProxy,
                            )
                        }

                        info.installStatus() == InstallStatus.DOWNLOADING ||
                            info.installStatus() == InstallStatus.PENDING -> {
                            currentAvailableVersionCode = info.availableVersionCode()
                            updateAppUpdateSnapshot(
                                state = NativeAppUpdateHelper.STATE_DOWNLOADING,
                                downloadPercent = currentDownloadPercent ?: 0,
                                message = "Downloading update in background...",
                                requestId = requestId,
                                replyProxy = replyProxy,
                            )
                        }

                        info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE &&
                            info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE) -> {
                            currentAvailableVersionCode = info.availableVersionCode()
                            updateAppUpdateSnapshot(
                                state = NativeAppUpdateHelper.STATE_AVAILABLE,
                                downloadPercent = null,
                                message = "A newer version is available on Google Play.",
                                requestId = requestId,
                                replyProxy = replyProxy,
                            )
                        }

                        info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE -> {
                            currentAvailableVersionCode = info.availableVersionCode()
                            updateAppUpdateSnapshot(
                                state = NativeAppUpdateHelper.STATE_ERROR,
                                downloadPercent = null,
                                message = "A new update is available on Google Play, but flexible update is not currently available on this device.",
                                requestId = requestId,
                                replyProxy = replyProxy,
                            )
                        }

                        else -> {
                            currentAvailableVersionCode = null
                            currentBytesDownloaded = 0L
                            currentTotalBytes = 0L
                            updateAppUpdateSnapshot(
                                state = NativeAppUpdateHelper.STATE_UP_TO_DATE,
                                downloadPercent = null,
                                message = "Already up to date.",
                                requestId = requestId,
                                replyProxy = replyProxy,
                            )
                        }
                    }
                }
                .addOnFailureListener { err ->
                    val mapped = if (err is InstallException) {
                        NativeAppUpdateHelper.classifyInstallErrorCode(err.errorCode)
                    } else {
                        NativeAppUpdateHelper.classifyInstallErrorCode(NativeAppUpdateHelper.ERR_UNKNOWN)
                    }
                    updateAppUpdateSnapshot(
                        state = mapped.state,
                        downloadPercent = mapped.downloadPercent,
                        message = mapped.message,
                        requestId = requestId,
                        replyProxy = replyProxy,
                    )
                }
        } catch (_: Exception) {
            val mapped = NativeAppUpdateHelper.classifyInstallErrorCode(
                NativeAppUpdateHelper.ERR_API_NOT_AVAILABLE,
            )
            updateAppUpdateSnapshot(
                state = mapped.state,
                downloadPercent = mapped.downloadPercent,
                message = mapped.message,
                requestId = requestId,
                replyProxy = replyProxy,
            )
        }
    }

    private fun startFlexiblePlayUpdate(
        requestId: String,
        replyProxy: JavaScriptReplyProxy,
    ) {
        if (!isInstalledFromPlayStore()) {
            updateAppUpdateSnapshot(
                state = NativeAppUpdateHelper.STATE_UNAVAILABLE_SIDELOADED,
                downloadPercent = null,
                message = NativeAppUpdateHelper.SIDELOADED_QA_MESSAGE,
                requestId = requestId,
                replyProxy = replyProxy,
            )
            return
        }

        ensureInstallStateListenerRegistered()

        val launchWithInfo: (AppUpdateInfo) -> Unit = { info ->
            if (info.installStatus() == InstallStatus.DOWNLOADED) {
                currentAvailableVersionCode = info.availableVersionCode()
                updateAppUpdateSnapshot(
                    state = NativeAppUpdateHelper.STATE_DOWNLOADED,
                    downloadPercent = 100,
                    message = "Update downloaded. Save any open entry, then tap Restart to update.",
                    requestId = requestId,
                    replyProxy = replyProxy,
                )
            } else if (info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE &&
                info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)
            ) {
                try {
                    val started = appUpdateManager.startUpdateFlowForResult(
                        info,
                        appUpdateLauncher,
                        AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build(),
                    )
                    if (started) {
                        currentAvailableVersionCode = info.availableVersionCode()
                        postAuthBridgeReply(
                            replyProxy,
                            buildUpdateStatusPayload(type = "update_result", requestId = requestId),
                        )
                    } else {
                        updateAppUpdateSnapshot(
                            state = NativeAppUpdateHelper.STATE_ERROR,
                            downloadPercent = null,
                            message = "Could not open Google Play update prompt. Please tap Retry.",
                            requestId = requestId,
                            replyProxy = replyProxy,
                        )
                    }
                } catch (_: IntentSender.SendIntentException) {
                    updateAppUpdateSnapshot(
                        state = NativeAppUpdateHelper.STATE_ERROR,
                        downloadPercent = null,
                        message = "Could not open Google Play update prompt. Please tap Retry.",
                        requestId = requestId,
                        replyProxy = replyProxy,
                    )
                } catch (_: Exception) {
                    updateAppUpdateSnapshot(
                        state = NativeAppUpdateHelper.STATE_ERROR,
                        downloadPercent = null,
                        message = "Could not start flexible update. Please tap Retry.",
                        requestId = requestId,
                        replyProxy = replyProxy,
                    )
                }
            } else {
                currentAvailableVersionCode = null
                updateAppUpdateSnapshot(
                    state = NativeAppUpdateHelper.STATE_UP_TO_DATE,
                    downloadPercent = null,
                    message = "Already up to date.",
                    requestId = requestId,
                    replyProxy = replyProxy,
                )
            }
        }

        val cached = cachedAppUpdateInfo
        if (cached != null &&
            cached.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE &&
            cached.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)
        ) {
            launchWithInfo(cached)
            return
        }

        try {
            appUpdateManager.appUpdateInfo
                .addOnSuccessListener { fresh ->
                    cachedAppUpdateInfo = fresh
                    launchWithInfo(fresh)
                }
                .addOnFailureListener { err ->
                    val mapped = if (err is InstallException) {
                        NativeAppUpdateHelper.classifyInstallErrorCode(err.errorCode)
                    } else {
                        NativeAppUpdateHelper.classifyInstallErrorCode(NativeAppUpdateHelper.ERR_UNKNOWN)
                    }
                    updateAppUpdateSnapshot(
                        state = mapped.state,
                        downloadPercent = mapped.downloadPercent,
                        message = mapped.message,
                        requestId = requestId,
                        replyProxy = replyProxy,
                    )
                }
        } catch (_: Exception) {
            val mapped = NativeAppUpdateHelper.classifyInstallErrorCode(
                NativeAppUpdateHelper.ERR_API_NOT_AVAILABLE,
            )
            updateAppUpdateSnapshot(
                state = mapped.state,
                downloadPercent = mapped.downloadPercent,
                message = mapped.message,
                requestId = requestId,
                replyProxy = replyProxy,
            )
        }
    }

    private fun completeFlexiblePlayUpdate(
        requestId: String,
        replyProxy: JavaScriptReplyProxy,
    ) {
        if (currentUpdateState != NativeAppUpdateHelper.STATE_DOWNLOADED) {
            postAuthBridgeReply(
                replyProxy,
                buildUpdateStatusPayload(type = "update_result", requestId = requestId),
            )
            return
        }
        try {
            appUpdateManager.completeUpdate()
                .addOnSuccessListener {
                    updateAppUpdateSnapshot(
                        state = NativeAppUpdateHelper.STATE_INSTALLING,
                        downloadPercent = 100,
                        message = "Restarting to finish update...",
                        requestId = requestId,
                        replyProxy = replyProxy,
                    )
                }
                .addOnFailureListener { err ->
                    val mapped = if (err is InstallException) {
                        NativeAppUpdateHelper.classifyInstallErrorCode(err.errorCode)
                    } else {
                        NativeAppUpdateHelper.classifyInstallErrorCode(NativeAppUpdateHelper.ERR_UNKNOWN)
                    }
                    updateAppUpdateSnapshot(
                        state = mapped.state,
                        downloadPercent = mapped.downloadPercent,
                        message = mapped.message,
                        requestId = requestId,
                        replyProxy = replyProxy,
                    )
                }
        } catch (_: Exception) {
            updateAppUpdateSnapshot(
                state = NativeAppUpdateHelper.STATE_ERROR,
                downloadPercent = null,
                message = "Could not finish installing the update. Please try again.",
                requestId = requestId,
                replyProxy = replyProxy,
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
        val normalizedPath = LocalAssetRouter.resolveAppLinkPath(
            scheme = uri.scheme,
            host = uri.host,
            rawPath = uri.path,
            expectedHost = BuildConfig.APP_LINK_HOST,
        ) ?: return null

        val query = uri.encodedQuery?.let { "?$it" }.orEmpty()
        val fragment = uri.encodedFragment?.let { "#$it" }.orEmpty()
        return "https://$APP_HOST$normalizedPath$query$fragment"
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
