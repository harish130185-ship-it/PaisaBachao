package `in`.paisabachao.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VoiceSpeechHelperTest {
    @Test
    fun normalizesLocalesAndBuildsFallbackChains() {
        assertEquals("hi-IN", VoiceSpeechHelper.normalizeLocale("hi"))
        assertEquals("hi-IN", VoiceSpeechHelper.normalizeLocale("hi_IN"))
        assertEquals("gu-IN", VoiceSpeechHelper.normalizeLocale("gu"))
        assertEquals("en-IN", VoiceSpeechHelper.normalizeLocale("hg"))
        assertEquals("en-IN", VoiceSpeechHelper.normalizeLocale(""))
        assertEquals("en-IN", VoiceSpeechHelper.normalizeLocale(null))

        assertEquals("hi-IN", VoiceSpeechHelper.fallbackLocaleFor("gu-IN"))
        assertEquals("en-IN", VoiceSpeechHelper.fallbackLocaleFor("hi-IN"))
        assertEquals("en-US", VoiceSpeechHelper.fallbackLocaleFor("en-IN"))
        assertNull(VoiceSpeechHelper.fallbackLocaleFor("en-US"))
    }

    @Test
    fun mapsSpeechRecognizerErrorsAndFallbackPolicies() {
        val langUnavailOffline = VoiceSpeechHelper.mapError(
            errorCode = VoiceSpeechHelper.ERROR_LANGUAGE_UNAVAILABLE,
            usedPreferOffline = true,
            canFallbackLocale = true,
        )
        assertEquals("ERROR_LANGUAGE_UNAVAILABLE", langUnavailOffline.codeName)
        assertTrue(langUnavailOffline.shouldRetryWithoutOffline)
        assertTrue(langUnavailOffline.shouldTryFallbackLocale)
        assertTrue(langUnavailOffline.retryable)
        assertTrue(langUnavailOffline.message.contains("13"))

        val clientOffline = VoiceSpeechHelper.mapError(
            errorCode = VoiceSpeechHelper.ERROR_CLIENT,
            usedPreferOffline = true,
            canFallbackLocale = false,
        )
        assertEquals("ERROR_CLIENT", clientOffline.codeName)
        assertTrue(clientOffline.shouldRetryWithoutOffline)
        assertFalse(clientOffline.shouldTryFallbackLocale)

        val denied = VoiceSpeechHelper.mapError(
            errorCode = VoiceSpeechHelper.ERROR_INSUFFICIENT_PERMISSIONS,
            usedPreferOffline = false,
        )
        assertEquals("ERROR_INSUFFICIENT_PERMISSIONS", denied.codeName)
        assertFalse(denied.retryable)
        assertFalse(denied.shouldRetryWithoutOffline)

        val noMatch = VoiceSpeechHelper.mapError(
            errorCode = VoiceSpeechHelper.ERROR_NO_MATCH,
            usedPreferOffline = true,
        )
        assertEquals("ERROR_NO_MATCH", noMatch.codeName)
        assertFalse(noMatch.shouldRetryWithoutOffline)
        assertTrue(noMatch.retryable)
        assertTrue(noMatch.message.contains("7"))

        val busy = VoiceSpeechHelper.mapError(VoiceSpeechHelper.ERROR_RECOGNIZER_BUSY)
        assertEquals("ERROR_RECOGNIZER_BUSY", busy.codeName)
        assertTrue(busy.message.contains("8"))
    }

    @Test
    fun selectsPreferredGoogleProviderWhenMultipleExist() {
        assertEquals(
            "com.google.android.tts",
            VoiceSpeechHelper.selectPreferredProvider(
                listOf("com.vendor.voice", "com.google.android.tts", "com.google.android.googlequicksearchbox"),
            ),
        )
        assertEquals(
            "com.google.android.googlequicksearchbox",
            VoiceSpeechHelper.selectPreferredProvider(
                listOf("com.vendor.voice", "com.google.android.googlequicksearchbox"),
            ),
        )
        assertEquals(
            "com.vendor.voice",
            VoiceSpeechHelper.selectPreferredProvider(listOf("com.vendor.voice")),
        )
        assertNull(VoiceSpeechHelper.selectPreferredProvider(emptyList()))
    }

    @Test
    fun blocksDuplicateStartsAndSameClientSession() {
        assertTrue(
            VoiceSpeechHelper.shouldIgnoreDuplicateStart(
                isListeningOrStarting = true,
                elapsedSinceLastStartMs = 120L,
                requestedClientSessionId = "s-2",
                activeClientSessionId = "s-1",
            ),
        )
        assertTrue(
            VoiceSpeechHelper.shouldIgnoreDuplicateStart(
                isListeningOrStarting = false,
                elapsedSinceLastStartMs = 2000L,
                requestedClientSessionId = "s-1",
                activeClientSessionId = "s-1",
            ),
        )
        assertFalse(
            VoiceSpeechHelper.shouldIgnoreDuplicateStart(
                isListeningOrStarting = false,
                elapsedSinceLastStartMs = 1500L,
                requestedClientSessionId = "s-2",
                activeClientSessionId = "s-1",
            ),
        )
    }

    @Test
    fun classifiesMicPermissionDismissalWithoutFalsePermanentDenial() {
        // First-time Back press dismissal (even if fast) must be CANCELLED, never permanent.
        assertEquals(
            VoiceSpeechHelper.MicPermissionOutcome.CANCELLED,
            VoiceSpeechHelper.classifyMicPermissionDenial(
                preRationale = false,
                postRationale = false,
                elapsedMs = 900L,
                previousDenialCount = 0,
                sawRationaleBefore = false,
                priorConfirmedPermanent = false,
            ),
        )
        assertEquals(
            VoiceSpeechHelper.MicPermissionOutcome.CANCELLED,
            VoiceSpeechHelper.classifyMicPermissionDenial(
                preRationale = false,
                postRationale = false,
                elapsedMs = 100L,
                previousDenialCount = 0,
                sawRationaleBefore = false,
                priorConfirmedPermanent = false,
            ),
        )
        // First explicit "Don't allow" -> OS sets postRationale = true -> temporary denial.
        assertEquals(
            VoiceSpeechHelper.MicPermissionOutcome.DENIED_TEMPORARY,
            VoiceSpeechHelper.classifyMicPermissionDenial(
                preRationale = false,
                postRationale = true,
                elapsedMs = 1200L,
                previousDenialCount = 0,
                sawRationaleBefore = false,
                priorConfirmedPermanent = false,
            ),
        )
        // Pressing Back on second prompt while rationale stays true -> temporary, still retryable.
        assertEquals(
            VoiceSpeechHelper.MicPermissionOutcome.DENIED_TEMPORARY,
            VoiceSpeechHelper.classifyMicPermissionDenial(
                preRationale = true,
                postRationale = true,
                elapsedMs = 800L,
                previousDenialCount = 1,
                sawRationaleBefore = true,
                priorConfirmedPermanent = false,
            ),
        )
        // Second explicit "Don't allow" -> preRationale=true transitions to postRationale=false -> permanent.
        assertEquals(
            VoiceSpeechHelper.MicPermissionOutcome.DENIED_PERMANENT,
            VoiceSpeechHelper.classifyMicPermissionDenial(
                preRationale = true,
                postRationale = false,
                elapsedMs = 1100L,
                previousDenialCount = 1,
                sawRationaleBefore = true,
                priorConfirmedPermanent = false,
            ),
        )
        // OS immediately suppresses prompt after prior rationale -> permanent.
        assertEquals(
            VoiceSpeechHelper.MicPermissionOutcome.DENIED_PERMANENT,
            VoiceSpeechHelper.classifyMicPermissionDenial(
                preRationale = false,
                postRationale = false,
                elapsedMs = 60L,
                previousDenialCount = 1,
                sawRationaleBefore = true,
                priorConfirmedPermanent = false,
            ),
        )
        // Prior confirmed permanent stays permanent while !postRationale.
        assertEquals(
            VoiceSpeechHelper.MicPermissionOutcome.DENIED_PERMANENT,
            VoiceSpeechHelper.classifyMicPermissionDenial(
                preRationale = false,
                postRationale = false,
                elapsedMs = 500L,
                previousDenialCount = 2,
                sawRationaleBefore = true,
                priorConfirmedPermanent = true,
            ),
        )
    }
}
