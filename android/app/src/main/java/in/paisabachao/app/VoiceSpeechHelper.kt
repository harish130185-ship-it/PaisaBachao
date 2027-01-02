package `in`.paisabachao.app

/**
 * Pure JVM helper for Android SpeechRecognizer error mapping, locale fallback chains,
 * and offline-preference retry policy. Kept free of Android framework calls so unit tests
 * can verify every real-device failure mode deterministically.
 */
object VoiceSpeechHelper {
    // Mirror of android.speech.SpeechRecognizer error constants for pure JVM testing
    const val ERROR_NETWORK_TIMEOUT = 1
    const val ERROR_NETWORK = 2
    const val ERROR_AUDIO = 3
    const val ERROR_SERVER = 4
    const val ERROR_CLIENT = 5
    const val ERROR_SPEECH_TIMEOUT = 6
    const val ERROR_NO_MATCH = 7
    const val ERROR_RECOGNIZER_BUSY = 8
    const val ERROR_INSUFFICIENT_PERMISSIONS = 9
    const val ERROR_TOO_MANY_REQUESTS = 10
    const val ERROR_SERVER_DISCONNECTED = 11
    const val ERROR_LANGUAGE_NOT_SUPPORTED = 12
    const val ERROR_LANGUAGE_UNAVAILABLE = 13
    const val ERROR_CANNOT_CHECK_SUPPORT = 14
    const val ERROR_CANNOT_LISTEN_TO_DOWNLOAD_CONSTRAINTS = 15

    // Natural speaking pauses (milliseconds)
    const val MIN_SPEECH_LENGTH_MS = 6000L
    const val COMPLETE_SILENCE_MS = 2500L
    const val POSSIBLY_COMPLETE_SILENCE_MS = 2000L

    data class VoiceErrorInfo(
        val errorCode: Int,
        val codeName: String,
        val message: String,
        val retryable: Boolean,
        val shouldRetryWithoutOffline: Boolean,
        val shouldTryFallbackLocale: Boolean,
    )

    fun normalizeLocale(raw: String?): String {
        val clean = raw?.trim().orEmpty().replace('_', '-')
        if (clean.isEmpty()) return "en-IN"
        return when (clean.lowercase()) {
            "hi", "hi-in" -> "hi-IN"
            "gu", "gu-in" -> "gu-IN"
            "hg", "en-in", "en" -> "en-IN"
            "en-us" -> "en-US"
            else -> clean
        }
    }

    /**
     * Ordered fallback locales when a device speech provider rejects the requested language.
     * Never silently replaces a language that IS supported.
     */
    fun fallbackLocaleFor(requestedLocale: String): String? {
        return when (normalizeLocale(requestedLocale)) {
            "gu-IN" -> "hi-IN"
            "hi-IN" -> "en-IN"
            "en-IN" -> "en-US"
            else -> null
        }
    }

    /**
     * Picks the best available RecognitionService package, preferring Google speech services
     * only when multiple services are registered on the device.
     */
    fun selectPreferredProvider(availablePackages: List<String>): String? {
        val clean = availablePackages.map { it.trim() }.filter { it.isNotEmpty() }.distinct()
        if (clean.isEmpty()) return null
        val preferredOrder = listOf(
            "com.google.android.tts",
            "com.google.android.googlequicksearchbox",
            "com.google.android.as",
        )
        for (candidate in preferredOrder) {
            if (clean.contains(candidate)) return candidate
        }
        return clean.first()
    }

    fun mapError(
        errorCode: Int,
        usedPreferOffline: Boolean = false,
        canFallbackLocale: Boolean = false,
    ): VoiceErrorInfo {
        val retryOnlineIfOffline = usedPreferOffline && (
            errorCode == ERROR_LANGUAGE_UNAVAILABLE ||
                errorCode == ERROR_LANGUAGE_NOT_SUPPORTED ||
                errorCode == ERROR_NETWORK ||
                errorCode == ERROR_NETWORK_TIMEOUT ||
                errorCode == ERROR_CLIENT ||
                errorCode == ERROR_SERVER_DISCONNECTED ||
                errorCode == ERROR_CANNOT_CHECK_SUPPORT ||
                errorCode == ERROR_CANNOT_LISTEN_TO_DOWNLOAD_CONSTRAINTS
            )
        val tryLocaleFallback = canFallbackLocale && (
            errorCode == ERROR_LANGUAGE_UNAVAILABLE ||
                errorCode == ERROR_LANGUAGE_NOT_SUPPORTED
            )

        return when (errorCode) {
            ERROR_NETWORK_TIMEOUT -> VoiceErrorInfo(
                errorCode,
                "ERROR_NETWORK_TIMEOUT",
                "Speech service timed out. Check your connection and tap Retry. (Error 1)",
                retryable = true,
                shouldRetryWithoutOffline = retryOnlineIfOffline,
                shouldTryFallbackLocale = false,
            )
            ERROR_NETWORK -> VoiceErrorInfo(
                errorCode,
                "ERROR_NETWORK",
                "Network error during speech recognition. Check internet or offline speech pack and tap Retry. (Error 2)",
                retryable = true,
                shouldRetryWithoutOffline = retryOnlineIfOffline,
                shouldTryFallbackLocale = false,
            )
            ERROR_AUDIO -> VoiceErrorInfo(
                errorCode,
                "ERROR_AUDIO",
                "Could not record audio from the microphone. Close other mic apps and tap Retry. (Error 3)",
                retryable = true,
                shouldRetryWithoutOffline = false,
                shouldTryFallbackLocale = false,
            )
            ERROR_SERVER -> VoiceErrorInfo(
                errorCode,
                "ERROR_SERVER",
                "Device speech service returned an error. Please tap Retry or type below. (Error 4)",
                retryable = true,
                shouldRetryWithoutOffline = false,
                shouldTryFallbackLocale = false,
            )
            ERROR_CLIENT -> VoiceErrorInfo(
                errorCode,
                "ERROR_CLIENT",
                "Speech recognizer stopped unexpectedly. Please tap Retry. (Error 5)",
                retryable = true,
                shouldRetryWithoutOffline = retryOnlineIfOffline,
                shouldTryFallbackLocale = false,
            )
            ERROR_SPEECH_TIMEOUT -> VoiceErrorInfo(
                errorCode,
                "ERROR_SPEECH_TIMEOUT",
                "No speech detected. Please tap Retry and speak clearly. (Error 6)",
                retryable = true,
                shouldRetryWithoutOffline = false,
                shouldTryFallbackLocale = false,
            )
            ERROR_NO_MATCH -> VoiceErrorInfo(
                errorCode,
                "ERROR_NO_MATCH",
                "Could not hear a clear phrase. Tap Retry and speak naturally. (Error 7)",
                retryable = true,
                shouldRetryWithoutOffline = false,
                shouldTryFallbackLocale = false,
            )
            ERROR_RECOGNIZER_BUSY -> VoiceErrorInfo(
                errorCode,
                "ERROR_RECOGNIZER_BUSY",
                "Speech recognizer is busy. Wait a moment and tap Retry. (Error 8)",
                retryable = true,
                shouldRetryWithoutOffline = false,
                shouldTryFallbackLocale = false,
            )
            ERROR_INSUFFICIENT_PERMISSIONS -> VoiceErrorInfo(
                errorCode,
                "ERROR_INSUFFICIENT_PERMISSIONS",
                "Microphone permission denied. Allow mic access or type below. (Error 9)",
                retryable = false,
                shouldRetryWithoutOffline = false,
                shouldTryFallbackLocale = false,
            )
            ERROR_TOO_MANY_REQUESTS -> VoiceErrorInfo(
                errorCode,
                "ERROR_TOO_MANY_REQUESTS",
                "Too many voice requests. Wait a few seconds and tap Retry. (Error 10)",
                retryable = true,
                shouldRetryWithoutOffline = false,
                shouldTryFallbackLocale = false,
            )
            ERROR_SERVER_DISCONNECTED -> VoiceErrorInfo(
                errorCode,
                "ERROR_SERVER_DISCONNECTED",
                "Speech service disconnected. Please tap Retry. (Error 11)",
                retryable = true,
                shouldRetryWithoutOffline = retryOnlineIfOffline,
                shouldTryFallbackLocale = false,
            )
            ERROR_LANGUAGE_NOT_SUPPORTED -> VoiceErrorInfo(
                errorCode,
                "ERROR_LANGUAGE_NOT_SUPPORTED",
                "Selected voice language is not supported by this device's speech service. (Error 12)",
                retryable = true,
                shouldRetryWithoutOffline = retryOnlineIfOffline,
                shouldTryFallbackLocale = tryLocaleFallback,
            )
            ERROR_LANGUAGE_UNAVAILABLE -> VoiceErrorInfo(
                errorCode,
                "ERROR_LANGUAGE_UNAVAILABLE",
                "Selected voice language pack is unavailable right now. Download it in Google Speech Settings or tap Retry. (Error 13)",
                retryable = true,
                shouldRetryWithoutOffline = retryOnlineIfOffline,
                shouldTryFallbackLocale = tryLocaleFallback,
            )
            ERROR_CANNOT_CHECK_SUPPORT -> VoiceErrorInfo(
                errorCode,
                "ERROR_CANNOT_CHECK_SUPPORT",
                "Could not verify language support on this device. Please tap Retry or type below. (Error 14)",
                retryable = true,
                shouldRetryWithoutOffline = retryOnlineIfOffline,
                shouldTryFallbackLocale = false,
            )
            ERROR_CANNOT_LISTEN_TO_DOWNLOAD_CONSTRAINTS -> VoiceErrorInfo(
                errorCode,
                "ERROR_CANNOT_LISTEN_TO_DOWNLOAD_CONSTRAINTS",
                "Offline voice pack is downloading or blocked by network settings. Please tap Retry. (Error 15)",
                retryable = true,
                shouldRetryWithoutOffline = retryOnlineIfOffline,
                shouldTryFallbackLocale = false,
            )
            else -> VoiceErrorInfo(
                errorCode,
                "ERROR_UNKNOWN_$errorCode",
                "Speech recognition error (code $errorCode). Please tap Retry or type below.",
                retryable = true,
                shouldRetryWithoutOffline = usedPreferOffline,
                shouldTryFallbackLocale = false,
            )
        }
    }

    enum class MicPermissionOutcome {
        CANCELLED,
        DENIED_TEMPORARY,
        DENIED_PERMANENT,
    }

    /**
     * Classifies an Android RECORD_AUDIO permission denial/dismissal without wrongly
     * treating a first-time Back dismissal (shouldShowRequestPermissionRationale == false)
     * as permanent denial.
     */
    fun classifyMicPermissionDenial(
        preRationale: Boolean,
        postRationale: Boolean,
        elapsedMs: Long,
        previousDenialCount: Int,
        sawRationaleBefore: Boolean,
        priorConfirmedPermanent: Boolean,
    ): MicPermissionOutcome {
        if (postRationale) {
            return MicPermissionOutcome.DENIED_TEMPORARY
        }
        // OS transitioned from showing rationale -> never ask again after explicit denial.
        if (preRationale) {
            return MicPermissionOutcome.DENIED_PERMANENT
        }
        // OS previously confirmed permanent denial and still reports !postRationale.
        if (priorConfirmedPermanent) {
            return MicPermissionOutcome.DENIED_PERMANENT
        }
        // OS auto-denied immediately without displaying a prompt after prior denials/rationale.
        if (elapsedMs in 0L..250L && (sawRationaleBefore || previousDenialCount >= 2)) {
            return MicPermissionOutcome.DENIED_PERMANENT
        }
        // First-time Back press / dismissal (never saw rationale before) is retryable.
        return MicPermissionOutcome.CANCELLED
    }

    /**
     * Prevents accidental duplicate starts when rapid double-taps or React StrictMode
     * invoke startListening twice in quick succession.
     */
    fun shouldIgnoreDuplicateStart(
        isListeningOrStarting: Boolean,
        elapsedSinceLastStartMs: Long,
        requestedClientSessionId: String?,
        activeClientSessionId: String?,
        debounceWindowMs: Long = 500L,
    ): Boolean {
        if (!requestedClientSessionId.isNullOrBlank() && requestedClientSessionId == activeClientSessionId) {
            return true
        }
        return isListeningOrStarting && elapsedSinceLastStartMs in 0L..debounceWindowMs
    }
}
