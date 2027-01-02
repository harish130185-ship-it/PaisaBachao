package `in`.paisabachao.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentSender
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.print.PrintAttributes
import android.print.PrintManager
import android.speech.RecognitionListener
import android.speech.RecognitionService
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.util.Base64
import android.util.Log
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
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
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
import java.io.File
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
    private var pendingExportRequestId: String? = null
    private var pendingExportFile: File? = null
    private var printWebView: WebView? = null

    private val createDocumentLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        val reqId = pendingExportRequestId
        val srcFile = pendingExportFile
        pendingExportRequestId = null
        pendingExportFile = null
        if (reqId.isNullOrEmpty()) return@registerForActivityResult
        if (result.resultCode != Activity.RESULT_OK || result.data?.data == null || srcFile == null) {
            dispatchFileExportResult(
                requestId = reqId,
                ok = false,
                cancelled = result.resultCode == Activity.RESULT_CANCELED,
                error = if (result.resultCode == Activity.RESULT_CANCELED) null else "No destination file selected.",
            )
            return@registerForActivityResult
        }
        val targetUri = result.data!!.data!!
        Thread {
            try {
                contentResolver.openOutputStream(targetUri, "w")?.use { out ->
                    srcFile.inputStream().use { input -> input.copyTo(out) }
                } ?: throw IllegalStateException("Could not open selected destination for writing.")
                dispatchFileExportResult(requestId = reqId, ok = true)
            } catch (ex: Exception) {
                dispatchFileExportResult(
                    requestId = reqId,
                    ok = false,
                    error = ex.message ?: "Failed to save exported file.",
                )
            }
        }.start()
    }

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
    private var pendingVoiceClientSessionId: String? = null
    private var activeVoiceClientSessionId: String? = null
    @Volatile private var voiceSessionId: Int = 0
    @Volatile private var isVoiceListeningOrStarting: Boolean = false
    @Volatile private var awaitingMicPermission: Boolean = false
    @Volatile private var micPermPreRationale: Boolean = false
    @Volatile private var micPermRequestedAtElapsedMs: Long = 0L
    @Volatile private var lastVoiceStartElapsedMs: Long = 0L
    private val mainHandler = Handler(Looper.getMainLooper())
    private var pendingVoiceStartRunnable: Runnable? = null
    private var tts: TextToSpeech? = null
    private var ttsReady: Boolean = false

    private fun micPermPrefs() = getSharedPreferences("pb_mic_perm_state", Context.MODE_PRIVATE)

    private fun resetMicPermissionState() {
        micPermPrefs().edit()
            .putInt("denial_count", 0)
            .putBoolean("saw_rationale", false)
            .putBoolean("confirmed_permanent", false)
            .apply()
    }

    private val micPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        val stillAwaiting = awaitingMicPermission
        awaitingMicPermission = false
        if (!stillAwaiting) {
            return@registerForActivityResult
        }
        val expectedToken = voiceSessionId
        val clientSession = pendingVoiceClientSessionId
        if (granted) {
            resetMicPermissionState()
            Log.i(VOICE_LOG_TAG, "RECORD_AUDIO granted for session=$expectedToken")
            scheduleSpeechRecognitionOnMainThread(
                localeTag = pendingVoiceLocale,
                sessionToken = expectedToken,
                clientSessionId = clientSession,
                preferOffline = shouldPreferOfflineSpeech(),
                allowOnlineFallback = true,
                allowLocaleFallback = true,
                delayMs = 0L,
            )
        } else {
            val prefs = micPermPrefs()
            val prevDenialCount = prefs.getInt("denial_count", 0)
            val sawRationaleBefore = prefs.getBoolean("saw_rationale", false)
            val priorConfirmedPermanent = prefs.getBoolean("confirmed_permanent", false)
            val preRationale = micPermPreRationale
            val postRationale = ActivityCompat.shouldShowRequestPermissionRationale(
                this,
                Manifest.permission.RECORD_AUDIO,
            )
            val elapsedMs = (SystemClock.elapsedRealtime() - micPermRequestedAtElapsedMs).coerceAtLeast(0L)
            val outcome = VoiceSpeechHelper.classifyMicPermissionDenial(
                preRationale = preRationale,
                postRationale = postRationale,
                elapsedMs = elapsedMs,
                previousDenialCount = prevDenialCount,
                sawRationaleBefore = sawRationaleBefore,
                priorConfirmedPermanent = priorConfirmedPermanent,
            )
            when (outcome) {
                VoiceSpeechHelper.MicPermissionOutcome.DENIED_TEMPORARY -> {
                    prefs.edit()
                        .putInt("denial_count", prevDenialCount + 1)
                        .putBoolean("saw_rationale", true)
                        .putBoolean("confirmed_permanent", false)
                        .apply()
                }
                VoiceSpeechHelper.MicPermissionOutcome.DENIED_PERMANENT -> {
                    prefs.edit()
                        .putInt("denial_count", prevDenialCount + 1)
                        .putBoolean("saw_rationale", sawRationaleBefore || preRationale)
                        .putBoolean("confirmed_permanent", true)
                        .apply()
                }
                VoiceSpeechHelper.MicPermissionOutcome.CANCELLED -> {
                    // Do not record a permanent denial or bump denial_count on a cancelled prompt
                }
            }
            val permanentlyDenied = outcome == VoiceSpeechHelper.MicPermissionOutcome.DENIED_PERMANENT
            val isCancelled = outcome == VoiceSpeechHelper.MicPermissionOutcome.CANCELLED
            Log.w(
                VOICE_LOG_TAG,
                "RECORD_AUDIO denied outcome=$outcome preRat=$preRationale postRat=$postRationale elapsedMs=$elapsedMs prevDenials=$prevDenialCount session=$expectedToken",
            )
            isVoiceListeningOrStarting = false
            activeVoiceClientSessionId = null
            pendingVoiceClientSessionId = null
            val message = when (outcome) {
                VoiceSpeechHelper.MicPermissionOutcome.DENIED_PERMANENT ->
                    "Microphone permission denied permanently. Open App Settings to allow Microphone, or type below."
                VoiceSpeechHelper.MicPermissionOutcome.DENIED_TEMPORARY ->
                    "Microphone permission denied. Tap Retry to allow mic access, or type your entry below."
                VoiceSpeechHelper.MicPermissionOutcome.CANCELLED ->
                    "Microphone permission prompt was cancelled. Tap Retry to allow mic access, or type below."
            }
            val codeName = when (outcome) {
                VoiceSpeechHelper.MicPermissionOutcome.DENIED_PERMANENT -> "PERMISSION_PERMANENTLY_DENIED"
                VoiceSpeechHelper.MicPermissionOutcome.DENIED_TEMPORARY -> "PERMISSION_DENIED_TEMPORARY"
                VoiceSpeechHelper.MicPermissionOutcome.CANCELLED -> "PERMISSION_CANCELLED"
            }
            dispatchVoiceResult(
                ok = false,
                transcript = null,
                error = message,
                errorCode = if (isCancelled) null else SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS,
                errorCodeName = codeName,
                retryable = !permanentlyDenied,
                permanentlyDenied = permanentlyDenied,
                clientSessionId = clientSession,
            )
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
                isVoiceAvailable = { isSpeechRecognitionAvailableInternal() },
                onStartVoice = { localeTag, clientSessionId ->
                    requestAndStartVoice(localeTag, clientSessionId)
                },
                onStopVoice = { stopSpeechRecognition() },
                onGetVoiceDiagnostics = { buildVoiceDiagnosticsJson() },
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
                onSaveOrShareFile = { requestId, fileName, mimeType, base64Data, action ->
                    handleSaveOrShareFile(requestId, fileName, mimeType, base64Data, action)
                },
                onExportPdfFromReport = { requestId, fileName, reportJson, action ->
                    handleExportPdfFromReport(requestId, fileName, reportJson, action)
                },
                onPrintHtmlDocument = { jobName, html ->
                    handlePrintHtmlDocument(jobName, html)
                },
                onShareText = { title, text ->
                    handleShareText(title, text)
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

    override fun onPause() {
        // Stop active recognition when app backgrounds, but NEVER abort while the system
        // microphone permission dialog or config change temporarily pauses MainActivity.
        if (!isChangingConfigurations && !awaitingMicPermission && isVoiceListeningOrStarting) {
            Log.i(VOICE_LOG_TAG, "onPause: stopping active voice session=$voiceSessionId")
            stopSpeechRecognition()
        }
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        refreshDownloadedUpdateStateIfPlayInstall()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            resetMicPermissionState()
        }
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
        pendingExportRequestId = null
        pendingExportFile = null
        try {
            printWebView?.destroy()
        } catch (_: Exception) {
            // ignore print WebView cleanup errors
        }
        printWebView = null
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

    private fun listRecognitionServicePackages(): List<String> {
        return try {
            val intent = Intent(RecognitionService.SERVICE_INTERFACE)
            val services = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.queryIntentServices(
                    intent,
                    PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_ALL.toLong()),
                )
            } else {
                @Suppress("DEPRECATION")
                packageManager.queryIntentServices(intent, 0)
            }
            services.mapNotNull { it.serviceInfo?.packageName?.trim()?.takeIf { pkg -> pkg.isNotEmpty() } }
                .distinct()
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun resolveRecognitionServiceComponent(): ComponentName? {
        return try {
            val intent = Intent(RecognitionService.SERVICE_INTERFACE)
            val services = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.queryIntentServices(
                    intent,
                    PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_ALL.toLong()),
                )
            } else {
                @Suppress("DEPRECATION")
                packageManager.queryIntentServices(intent, 0)
            }
            val availablePkgs = services.mapNotNull { it.serviceInfo?.packageName }
            val preferredPkg = VoiceSpeechHelper.selectPreferredProvider(availablePkgs) ?: return null
            val match = services.firstOrNull { it.serviceInfo?.packageName == preferredPkg }?.serviceInfo
                ?: return null
            ComponentName(match.packageName, match.name)
        } catch (_: Exception) {
            null
        }
    }

    private fun isSpeechRecognitionAvailableInternal(): Boolean {
        return SpeechRecognizer.isRecognitionAvailable(this) ||
            listRecognitionServicePackages().isNotEmpty()
    }

    private fun shouldPreferOfflineSpeech(): Boolean {
        // Only hint offline when Android confirms on-device recognition is installed.
        // Blindly forcing EXTRA_PREFER_OFFLINE=true causes immediate ERROR_LANGUAGE_UNAVAILABLE (13)
        // on phones lacking the Hindi/Hinglish/Gujarati offline pack.
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                SpeechRecognizer.isOnDeviceRecognitionAvailable(this)
            } catch (_: Exception) {
                false
            }
        } else {
            false
        }
    }

    private fun buildVoiceDiagnosticsJson(): String {
        val granted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO,
        ) == PackageManager.PERMISSION_GRANTED
        val providers = listRecognitionServicePackages()
        val preferred = VoiceSpeechHelper.selectPreferredProvider(providers)
        return JSONObject().apply {
            put("available", isSpeechRecognitionAvailableInternal())
            put("onDeviceAvailable", shouldPreferOfflineSpeech())
            put("permissionGranted", granted)
            put("providerPackage", preferred ?: JSONObject.NULL)
            put("providers", JSONArray(providers))
        }.toString()
    }

    private fun requestAndStartVoice(localeTag: String, clientSessionId: String? = null): Boolean {
        if (!isSpeechRecognitionAvailableInternal()) {
            Log.w(VOICE_LOG_TAG, "No RecognitionService available on device")
            dispatchVoiceResult(
                ok = false,
                transcript = null,
                error = "No speech recognition service found on this phone. Install/enable Google Speech Services or type below.",
                errorCode = -1,
                errorCodeName = "SERVICE_UNAVAILABLE",
                retryable = false,
                clientSessionId = clientSessionId,
            )
            return false
        }
        val normalizedLocale = VoiceSpeechHelper.normalizeLocale(localeTag)
        val nowElapsed = SystemClock.elapsedRealtime()
        if (
            VoiceSpeechHelper.shouldIgnoreDuplicateStart(
                isListeningOrStarting = isVoiceListeningOrStarting,
                elapsedSinceLastStartMs = nowElapsed - lastVoiceStartElapsedMs,
                requestedClientSessionId = clientSessionId,
                activeClientSessionId = activeVoiceClientSessionId,
            )
        ) {
            Log.i(VOICE_LOG_TAG, "Ignoring duplicate startVoiceRecognition (client=$clientSessionId)")
            return true
        }

        lastVoiceStartElapsedMs = nowElapsed
        pendingVoiceLocale = normalizedLocale
        pendingVoiceClientSessionId = clientSessionId
        activeVoiceClientSessionId = clientSessionId
        val sessionToken = ++voiceSessionId
        isVoiceListeningOrStarting = true
        stopSpeakingInternal()

        mainHandler.post {
            if (sessionToken != voiceSessionId || isDestroyed || isFinishing) {
                return@post
            }
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.RECORD_AUDIO,
            ) == PackageManager.PERMISSION_GRANTED
            if (granted) {
                resetMicPermissionState()
                awaitingMicPermission = false
                val hadExistingRecognizer = speechRecognizer != null
                cancelPendingStartAndDestroyRecognizer()
                scheduleSpeechRecognitionOnMainThread(
                    localeTag = normalizedLocale,
                    sessionToken = sessionToken,
                    clientSessionId = clientSessionId,
                    preferOffline = shouldPreferOfflineSpeech(),
                    allowOnlineFallback = true,
                    allowLocaleFallback = true,
                    // Give remote RecognitionService binder time to release when replacing a live instance
                    delayMs = if (hadExistingRecognizer) 150L else 0L,
                )
            } else {
                micPermPreRationale = ActivityCompat.shouldShowRequestPermissionRationale(
                    this,
                    Manifest.permission.RECORD_AUDIO,
                )
                micPermRequestedAtElapsedMs = SystemClock.elapsedRealtime()
                awaitingMicPermission = true
                dispatchVoiceState(
                    state = "requesting_permission",
                    locale = normalizedLocale,
                    clientSessionId = clientSessionId,
                )
                micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
            }
        }
        return true
    }

    private fun scheduleSpeechRecognitionOnMainThread(
        localeTag: String,
        sessionToken: Int,
        clientSessionId: String?,
        preferOffline: Boolean,
        allowOnlineFallback: Boolean,
        allowLocaleFallback: Boolean,
        delayMs: Long,
        useExplicitComponent: Boolean = false,
    ) {
        pendingVoiceStartRunnable?.let { mainHandler.removeCallbacks(it) }
        val task = Runnable {
            pendingVoiceStartRunnable = null
            if (sessionToken != voiceSessionId || isDestroyed || isFinishing) return@Runnable
            beginSpeechRecognitionOnUiThread(
                localeTag = localeTag,
                sessionToken = sessionToken,
                clientSessionId = clientSessionId,
                preferOffline = preferOffline,
                allowOnlineFallback = allowOnlineFallback,
                allowLocaleFallback = allowLocaleFallback,
                useExplicitComponent = useExplicitComponent,
            )
        }
        pendingVoiceStartRunnable = task
        if (delayMs > 0L) {
            mainHandler.postDelayed(task, delayMs)
        } else {
            mainHandler.post(task)
        }
    }

    private fun beginSpeechRecognitionOnUiThread(
        localeTag: String,
        sessionToken: Int,
        clientSessionId: String?,
        preferOffline: Boolean,
        allowOnlineFallback: Boolean,
        allowLocaleFallback: Boolean,
        useExplicitComponent: Boolean = false,
    ) {
        if (sessionToken != voiceSessionId || isDestroyed || isFinishing) return
        stopSpeakingInternal()
        destroyRecognizerOnly()

        val explicitComponent = if (useExplicitComponent) resolveRecognitionServiceComponent() else null
        val providerPkg = explicitComponent?.packageName
            ?: VoiceSpeechHelper.selectPreferredProvider(listRecognitionServicePackages())
        Log.i(
            VOICE_LOG_TAG,
            "Starting SpeechRecognizer session=$sessionToken locale=$localeTag preferOffline=$preferOffline provider=${providerPkg ?: "default"}",
        )
        dispatchVoiceState(
            state = "initializing",
            locale = localeTag,
            preferOffline = preferOffline,
            provider = providerPkg,
            clientSessionId = clientSessionId,
        )

        var sawTerminalCallback = false
        var lastPartialText = ""
        try {
            val recognizer = if (explicitComponent != null) {
                SpeechRecognizer.createSpeechRecognizer(this, explicitComponent)
            } else {
                SpeechRecognizer.createSpeechRecognizer(this)
            }
            speechRecognizer = recognizer
            recognizer.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    if (sessionToken != voiceSessionId) return
                    Log.i(VOICE_LOG_TAG, "onReadyForSpeech session=$sessionToken locale=$localeTag")
                    dispatchVoiceState(
                        state = "ready",
                        locale = localeTag,
                        preferOffline = preferOffline,
                        provider = providerPkg,
                        clientSessionId = clientSessionId,
                    )
                }

                override fun onBeginningOfSpeech() {
                    if (sessionToken != voiceSessionId) return
                    dispatchVoiceState(
                        state = "speaking",
                        locale = localeTag,
                        preferOffline = preferOffline,
                        provider = providerPkg,
                        clientSessionId = clientSessionId,
                    )
                }

                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}

                override fun onEndOfSpeech() {
                    if (sessionToken != voiceSessionId) return
                    dispatchVoiceState(
                        state = "processing",
                        locale = localeTag,
                        preferOffline = preferOffline,
                        provider = providerPkg,
                        clientSessionId = clientSessionId,
                    )
                }

                override fun onError(error: Int) {
                    if (sessionToken != voiceSessionId || sawTerminalCallback) return
                    sawTerminalCallback = true
                    val fallbackLocale = if (allowLocaleFallback) {
                        VoiceSpeechHelper.fallbackLocaleFor(localeTag)
                    } else {
                        null
                    }
                    val info = VoiceSpeechHelper.mapError(
                        errorCode = error,
                        usedPreferOffline = preferOffline,
                        canFallbackLocale = fallbackLocale != null,
                    )
                    Log.w(
                        VOICE_LOG_TAG,
                        "onError session=$sessionToken code=${info.codeName}($error) locale=$localeTag preferOffline=$preferOffline provider=${providerPkg ?: "default"}",
                    )

                    // Destroy cleanly without calling stopListening()+cancel() inside onError
                    destroyRecognizerIfCurrent(sessionToken, cancelFirst = false)

                    // One-time automatic fallback from offline preference to default/online provider
                    if (info.shouldRetryWithoutOffline && allowOnlineFallback) {
                        Log.i(VOICE_LOG_TAG, "Retrying session=$sessionToken without EXTRA_PREFER_OFFLINE")
                        dispatchVoiceState(
                            state = "retrying_online",
                            locale = localeTag,
                            preferOffline = false,
                            provider = providerPkg,
                            clientSessionId = clientSessionId,
                        )
                        scheduleSpeechRecognitionOnMainThread(
                            localeTag = localeTag,
                            sessionToken = sessionToken,
                            clientSessionId = clientSessionId,
                            preferOffline = false,
                            allowOnlineFallback = false,
                            allowLocaleFallback = allowLocaleFallback,
                            delayMs = 200L,
                            useExplicitComponent = useExplicitComponent,
                        )
                        return
                    }

                    // One-time fallback if a device rejects the exact locale (e.g. gu-IN -> hi-IN -> en-IN)
                    if (info.shouldTryFallbackLocale && fallbackLocale != null) {
                        Log.i(VOICE_LOG_TAG, "Retrying session=$sessionToken with fallback locale=$fallbackLocale")
                        dispatchVoiceState(
                            state = "retrying_online",
                            locale = fallbackLocale,
                            preferOffline = false,
                            provider = providerPkg,
                            clientSessionId = clientSessionId,
                        )
                        scheduleSpeechRecognitionOnMainThread(
                            localeTag = fallbackLocale,
                            sessionToken = sessionToken,
                            clientSessionId = clientSessionId,
                            preferOffline = false,
                            allowOnlineFallback = false,
                            allowLocaleFallback = false,
                            delayMs = 200L,
                            useExplicitComponent = useExplicitComponent,
                        )
                        return
                    }

                    // One-time explicit component retry if default binding failed with CLIENT/SERVER_DISCONNECTED
                    if (
                        !useExplicitComponent &&
                        (error == SpeechRecognizer.ERROR_CLIENT || error == SpeechRecognizer.ERROR_SERVER_DISCONNECTED) &&
                        resolveRecognitionServiceComponent() != null
                    ) {
                        Log.i(VOICE_LOG_TAG, "Retrying session=$sessionToken with explicit RecognitionService component")
                        scheduleSpeechRecognitionOnMainThread(
                            localeTag = localeTag,
                            sessionToken = sessionToken,
                            clientSessionId = clientSessionId,
                            preferOffline = false,
                            allowOnlineFallback = false,
                            allowLocaleFallback = false,
                            delayMs = 250L,
                            useExplicitComponent = true,
                        )
                        return
                    }

                    isVoiceListeningOrStarting = false
                    activeVoiceClientSessionId = null
                    pendingVoiceClientSessionId = null
                    dispatchVoiceResult(
                        ok = false,
                        transcript = null,
                        error = info.message,
                        errorCode = info.errorCode,
                        errorCodeName = info.codeName,
                        retryable = info.retryable,
                        provider = providerPkg,
                        clientSessionId = clientSessionId,
                    )
                }

                override fun onResults(results: Bundle?) {
                    if (sessionToken != voiceSessionId || sawTerminalCallback) return
                    sawTerminalCallback = true
                    val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    val cleanMatches = matches
                        ?.map { it.trim() }
                        ?.filter { it.isNotEmpty() }
                        ?.distinct()
                        ?.take(5)
                        .orEmpty()
                    val top = cleanMatches.firstOrNull().orEmpty().ifEmpty { lastPartialText.trim() }
                    Log.i(
                        VOICE_LOG_TAG,
                        "onResults session=$sessionToken hasText=${top.isNotEmpty()} count=${cleanMatches.size}",
                    )
                    destroyRecognizerIfCurrent(sessionToken, cancelFirst = false)
                    isVoiceListeningOrStarting = false
                    activeVoiceClientSessionId = null
                    pendingVoiceClientSessionId = null
                    if (top.isNotEmpty()) {
                        dispatchVoiceResult(
                            ok = true,
                            transcript = top,
                            error = null,
                            alternatives = if (cleanMatches.isNotEmpty()) cleanMatches else listOf(top),
                            provider = providerPkg,
                            clientSessionId = clientSessionId,
                        )
                    } else {
                        val info = VoiceSpeechHelper.mapError(SpeechRecognizer.ERROR_NO_MATCH)
                        dispatchVoiceResult(
                            ok = false,
                            transcript = null,
                            error = info.message,
                            errorCode = info.errorCode,
                            errorCodeName = info.codeName,
                            retryable = true,
                            provider = providerPkg,
                            clientSessionId = clientSessionId,
                        )
                    }
                }

                override fun onPartialResults(partialResults: Bundle?) {
                    if (sessionToken != voiceSessionId) return
                    val partial = partialResults
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                        ?.trim()
                        .orEmpty()
                    if (partial.isNotEmpty()) {
                        lastPartialText = partial
                        dispatchVoiceState(
                            state = "partial",
                            partial = partial,
                            locale = localeTag,
                            preferOffline = preferOffline,
                            provider = providerPkg,
                            clientSessionId = clientSessionId,
                        )
                    }
                }

                override fun onEvent(eventType: Int, params: Bundle?) {}
            })

            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, localeTag)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, localeTag)
                putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, packageName)
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
                putExtra(
                    RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS,
                    VoiceSpeechHelper.MIN_SPEECH_LENGTH_MS,
                )
                putExtra(
                    RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS,
                    VoiceSpeechHelper.COMPLETE_SILENCE_MS,
                )
                putExtra(
                    RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS,
                    VoiceSpeechHelper.POSSIBLY_COMPLETE_SILENCE_MS,
                )
                if (preferOffline) {
                    putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                }
            }
            recognizer.startListening(intent)
        } catch (e: Exception) {
            Log.e(VOICE_LOG_TAG, "startListening exception session=$sessionToken type=${e.javaClass.simpleName}")
            if (sessionToken == voiceSessionId) {
                destroyRecognizerIfCurrent(sessionToken, cancelFirst = false)
                isVoiceListeningOrStarting = false
                activeVoiceClientSessionId = null
                pendingVoiceClientSessionId = null
                dispatchVoiceResult(
                    ok = false,
                    transcript = null,
                    error = "Could not start voice recognition (${e.javaClass.simpleName}). Please tap Retry or type below.",
                    errorCode = -2,
                    errorCodeName = "START_EXCEPTION",
                    retryable = true,
                    provider = providerPkg,
                    clientSessionId = clientSessionId,
                )
            }
        }
    }

    private fun cancelPendingStartAndDestroyRecognizer() {
        pendingVoiceStartRunnable?.let { mainHandler.removeCallbacks(it) }
        pendingVoiceStartRunnable = null
        destroyRecognizerOnly(cancelFirst = true)
    }

    private fun destroyRecognizerOnly(cancelFirst: Boolean = true) {
        val current = speechRecognizer
        speechRecognizer = null
        if (current != null) {
            try {
                if (cancelFirst) {
                    current.cancel()
                }
            } catch (_: Exception) {
                // ignore cancel errors
            }
            try {
                current.destroy()
            } catch (_: Exception) {
                // ignore destroy errors
            }
        }
    }

    private fun destroyRecognizerIfCurrent(sessionToken: Int, cancelFirst: Boolean = false) {
        if (sessionToken != voiceSessionId) return
        destroyRecognizerOnly(cancelFirst = cancelFirst)
    }

    private fun stopSpeechRecognition() {
        voiceSessionId += 1
        awaitingMicPermission = false
        isVoiceListeningOrStarting = false
        activeVoiceClientSessionId = null
        pendingVoiceClientSessionId = null
        mainHandler.post {
            cancelPendingStartAndDestroyRecognizer()
        }
    }

    private fun dispatchVoiceState(
        state: String,
        partial: String? = null,
        locale: String? = null,
        preferOffline: Boolean? = null,
        provider: String? = null,
        clientSessionId: String? = null,
    ) {
        if (!::webView.isInitialized || isDestroyed || isFinishing) return
        val payload = JSONObject().apply {
            put("state", state)
            if (partial != null) put("partial", partial)
            if (locale != null) put("locale", locale)
            if (preferOffline != null) put("preferOffline", preferOffline)
            if (provider != null) put("provider", provider)
            if (clientSessionId != null) put("clientSessionId", clientSessionId)
        }.toString()
        webView.post {
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('paisabachao-android-voice-state', { detail: $payload }));",
                null,
            )
        }
    }

    private fun dispatchVoiceResult(
        ok: Boolean,
        transcript: String?,
        error: String?,
        alternatives: List<String> = emptyList(),
        errorCode: Int? = null,
        errorCodeName: String? = null,
        retryable: Boolean? = null,
        permanentlyDenied: Boolean? = null,
        provider: String? = null,
        clientSessionId: String? = null,
    ) {
        if (!::webView.isInitialized || isDestroyed || isFinishing) return
        val payload = JSONObject().apply {
            put("ok", ok)
            if (transcript != null) put("transcript", transcript)
            if (alternatives.isNotEmpty()) put("alternatives", JSONArray(alternatives))
            if (error != null) put("error", error)
            if (errorCode != null) put("errorCode", errorCode)
            if (errorCodeName != null) put("errorCodeName", errorCodeName)
            if (retryable != null) put("retryable", retryable)
            if (permanentlyDenied != null) put("permanentlyDenied", permanentlyDenied)
            if (provider != null) put("provider", provider)
            if (clientSessionId != null) put("clientSessionId", clientSessionId)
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

    private fun dispatchFileExportResult(
        requestId: String,
        ok: Boolean,
        cancelled: Boolean = false,
        error: String? = null,
    ) {
        if (!::webView.isInitialized) return
        val payload = JSONObject().apply {
            put("requestId", requestId)
            put("ok", ok)
            put("cancelled", cancelled)
            if (!error.isNullOrBlank()) put("error", error)
        }.toString()
        webView.post {
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('paisabachao-android-file-result',{detail:$payload}));",
                null,
            )
        }
    }

    private fun launchSaveOrShareForFile(
        requestId: String,
        file: File,
        safeName: String,
        mimeType: String,
        action: String,
    ) {
        runOnUiThread {
            if (isDestroyed || isFinishing) {
                dispatchFileExportResult(requestId, ok = false, error = "Activity is closing.")
                return@runOnUiThread
            }
            try {
                if (action.equals("share", ignoreCase = true)) {
                    val uri = FileProvider.getUriForFile(
                        this,
                        "$packageName.fileprovider",
                        file,
                    )
                    val sendIntent = Intent(Intent.ACTION_SEND).apply {
                        type = mimeType
                        putExtra(Intent.EXTRA_STREAM, uri)
                        putExtra(Intent.EXTRA_SUBJECT, safeName)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    val chooser = Intent.createChooser(sendIntent, "Share $safeName")
                    startActivity(chooser)
                    dispatchFileExportResult(requestId, ok = true)
                } else {
                    pendingExportRequestId = requestId
                    pendingExportFile = file
                    val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = mimeType
                        putExtra(Intent.EXTRA_TITLE, safeName)
                    }
                    createDocumentLauncher.launch(intent)
                }
            } catch (ex: Exception) {
                pendingExportRequestId = null
                pendingExportFile = null
                dispatchFileExportResult(
                    requestId,
                    ok = false,
                    error = ex.message ?: "Could not open native file handler.",
                )
            }
        }
    }

    private fun handleSaveOrShareFile(
        requestId: String,
        fileName: String,
        mimeType: String,
        base64Data: String,
        action: String,
    ): Boolean {
        if (requestId.isBlank() || base64Data.isBlank()) return false
        val safeName = NativeExportHelper.sanitizeFileName(fileName)
        val safeMime = NativeExportHelper.normalizeMimeType(mimeType)
        Thread {
            try {
                val bytes = Base64.decode(base64Data, Base64.DEFAULT)
                val exportsDir = File(cacheDir, "exports")
                val outFile = NativeExportHelper.writeSafeExportFile(exportsDir, safeName, bytes)
                launchSaveOrShareForFile(requestId, outFile, safeName, safeMime, action)
            } catch (ex: Exception) {
                dispatchFileExportResult(
                    requestId,
                    ok = false,
                    error = ex.message ?: "Could not prepare export file.",
                )
            }
        }.start()
        return true
    }

    private fun handleExportPdfFromReport(
        requestId: String,
        fileName: String,
        reportJson: String,
        action: String,
    ): Boolean {
        if (requestId.isBlank() || reportJson.isBlank()) return false
        val safeName = NativeExportHelper.sanitizeFileName(fileName, ".pdf")
        Thread {
            try {
                val pdfBytes = NativeExportHelper.generateReportPdfBytes(reportJson)
                val exportsDir = File(cacheDir, "exports")
                val outFile = NativeExportHelper.writeSafeExportFile(exportsDir, safeName, pdfBytes)
                launchSaveOrShareForFile(requestId, outFile, safeName, "application/pdf", action)
            } catch (ex: Exception) {
                dispatchFileExportResult(
                    requestId,
                    ok = false,
                    error = ex.message ?: "Could not generate PDF report.",
                )
            }
        }.start()
        return true
    }

    private fun handlePrintHtmlDocument(jobName: String, html: String): Boolean {
        if (html.isBlank()) return false
        val safeJob = NativeExportHelper.sanitizeFileName(jobName.ifBlank { "PaisaBachao-Report" })
        return try {
            runOnUiThread {
                try {
                    printWebView?.destroy()
                    val tempWebView = WebView(this)
                    printWebView = tempWebView
                    tempWebView.settings.apply {
                        javaScriptEnabled = false
                        allowFileAccess = false
                        allowContentAccess = false
                        mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                    }
                    tempWebView.webViewClient = object : WebViewClient() {
                        override fun onPageFinished(view: WebView?, url: String?) {
                            try {
                                val printManager = getSystemService(Context.PRINT_SERVICE) as? PrintManager
                                if (printManager != null && view != null) {
                                    val adapter = view.createPrintDocumentAdapter(safeJob)
                                    val attrs = PrintAttributes.Builder()
                                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                                        .build()
                                    printManager.print(safeJob, adapter, attrs)
                                }
                            } catch (ex: Exception) {
                                Log.e(VOICE_LOG_TAG, "PrintManager failed: ${ex.message}")
                            }
                        }
                    }
                    tempWebView.loadDataWithBaseURL(
                        "https://$APP_HOST/",
                        html,
                        "text/html",
                        "UTF-8",
                        null,
                    )
                } catch (ex: Exception) {
                    Log.e(VOICE_LOG_TAG, "Print WebView error: ${ex.message}")
                }
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun handleShareText(title: String, text: String): Boolean {
        if (text.isBlank()) return false
        return try {
            runOnUiThread {
                try {
                    val sendIntent = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        if (title.isNotBlank()) putExtra(Intent.EXTRA_SUBJECT, title)
                        putExtra(Intent.EXTRA_TEXT, text)
                    }
                    val chooser = Intent.createChooser(
                        sendIntent,
                        title.ifBlank { "Share Statement" },
                    )
                    startActivity(chooser)
                } catch (ex: Exception) {
                    Log.e(VOICE_LOG_TAG, "Native text share failed: ${ex.message}")
                }
            }
            true
        } catch (_: Exception) {
            false
        }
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
        private const val VOICE_LOG_TAG = "PaisaBachaoVoice"
    }
}
