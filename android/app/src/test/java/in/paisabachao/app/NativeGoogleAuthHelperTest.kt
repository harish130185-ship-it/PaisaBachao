package `in`.paisabachao.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class NativeGoogleAuthHelperTest {
    @Test
    fun generatesCryptographicHexNonceAndMatchingSha256Hash() {
        assertEquals(
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            NativeGoogleAuthHelper.sha256Hex("abc"),
        )

        val first = NativeGoogleAuthHelper.generateNoncePair()
        val second = NativeGoogleAuthHelper.generateNoncePair()
        val hex64 = Regex("^[0-9a-f]{64}$")

        assertTrue(hex64.matches(first.rawNonce))
        assertTrue(hex64.matches(first.hashedNonce))
        assertNotEquals(first.rawNonce, first.hashedNonce)
        assertEquals(NativeGoogleAuthHelper.sha256Hex(first.rawNonce), first.hashedNonce)
        assertNotEquals(first.rawNonce, second.rawNonce)
        assertNotEquals(first.hashedNonce, second.hashedNonce)
    }

    @Test
    fun validatesPublicGoogleWebClientIdAndRejectsSecretsOrMalformedValues() {
        assertTrue(
            NativeGoogleAuthHelper.isValidGoogleWebClientId(
                "123456789012-abc123def456.apps.googleusercontent.com",
            ),
        )
        assertTrue(
            NativeGoogleAuthHelper.isValidGoogleWebClientId(
                "  987654321-web_client-id.apps.googleusercontent.com  ",
            ),
        )

        val invalid = listOf(
            null,
            "",
            "   ",
            "GOCSPX-fake-client-secret-value",
            "sb_secret_never_use_here",
            "not-a-client-id.example.com",
            "123456789012-abc.apps.googleusercontent.com\"injected",
            "123456789012-abc.apps.googleusercontent.com/extra",
            "abc-def.apps.googleusercontent.com",
        )
        for (value in invalid) {
            assertFalse("Expected rejection for: $value", NativeGoogleAuthHelper.isValidGoogleWebClientId(value))
        }
    }

    @Test
    fun restrictsAuthBridgeStrictlyToExactAppOriginMainFrame() {
        assertTrue(
            NativeGoogleAuthHelper.isAllowedAuthBridgeOrigin(
                "https://appassets.androidplatform.net",
                isMainFrame = true,
            ),
        )
        assertTrue(
            NativeGoogleAuthHelper.isAllowedAuthBridgeOrigin(
                "HTTPS://APPASSETS.ANDROIDPLATFORM.NET",
                isMainFrame = true,
            ),
        )

        assertFalse(
            NativeGoogleAuthHelper.isAllowedAuthBridgeOrigin(
                "https://appassets.androidplatform.net",
                isMainFrame = false,
            ),
        )
        val blockedOrigins = listOf(
            null,
            "",
            "http://appassets.androidplatform.net",
            "https://appassets.androidplatform.net:8443",
            "https://appassets.androidplatform.net/",
            "https://appassets.androidplatform.net.evil.com",
            "https://paisabachao.railplus.in",
            "https://accounts.google.com",
            "null",
        )
        for (origin in blockedOrigins) {
            assertFalse(
                "Expected rejection for origin: $origin",
                NativeGoogleAuthHelper.isAllowedAuthBridgeOrigin(origin, isMainFrame = true),
            )
        }
    }

    @Test
    fun verifiesCurrentWebViewUrlBeforeDeliveringTokens() {
        assertTrue(NativeGoogleAuthHelper.isAppOriginUrl("https://appassets.androidplatform.net"))
        assertTrue(NativeGoogleAuthHelper.isAppOriginUrl("https://appassets.androidplatform.net/login"))
        assertTrue(NativeGoogleAuthHelper.isAppOriginUrl("https://appassets.androidplatform.net/app?tab=1"))
        assertTrue(NativeGoogleAuthHelper.isAppOriginUrl("https://appassets.androidplatform.net#section"))

        assertFalse(NativeGoogleAuthHelper.isAppOriginUrl(null))
        assertFalse(NativeGoogleAuthHelper.isAppOriginUrl("http://appassets.androidplatform.net/login"))
        assertFalse(NativeGoogleAuthHelper.isAppOriginUrl("https://appassets.androidplatform.net.evil.com/login"))
        assertFalse(NativeGoogleAuthHelper.isAppOriginUrl("https://paisabachao.railplus.in/login"))
        assertFalse(NativeGoogleAuthHelper.isAppOriginUrl("https://accounts.google.com/"))
    }

    @Test
    fun validatesBridgeRequestTypeAndRequestId() {
        assertTrue(NativeGoogleAuthHelper.validateBridgeRequest("google_sign_in", "abcd1234efgh5678"))
        assertTrue(NativeGoogleAuthHelper.validateBridgeRequest("google_sign_out", "req_1234-5678"))
        assertTrue(NativeGoogleAuthHelper.validateBridgeRequest("ping", "12345678"))

        assertFalse(NativeGoogleAuthHelper.validateBridgeRequest("unknown", "abcd1234efgh5678"))
        assertFalse(NativeGoogleAuthHelper.validateBridgeRequest("", "abcd1234efgh5678"))
        assertFalse(NativeGoogleAuthHelper.validateBridgeRequest("google_sign_in", "short"))
        assertFalse(NativeGoogleAuthHelper.validateBridgeRequest("google_sign_in", "bad id with spaces"))
        assertFalse(NativeGoogleAuthHelper.validateBridgeRequest("google_sign_in", "bad\"quote1234"))
    }

    @Test
    fun mapsCredentialErrorsWithoutLeakingRawDetails() {
        val cancelled = NativeGoogleAuthHelper.mapCredentialError(
            isCancellation = true,
            isNoCredential = false,
            isUnsupported = false,
            isProviderConfigError = false,
            isInterrupted = false,
            isTokenParseError = false,
        )
        assertEquals("cancelled", cancelled.status)
        assertEquals("cancelled", cancelled.code)

        val noCred = NativeGoogleAuthHelper.mapCredentialError(
            isCancellation = false,
            isNoCredential = true,
            isUnsupported = false,
            isProviderConfigError = false,
            isInterrupted = false,
            isTokenParseError = false,
        )
        assertEquals("error", noCred.status)
        assertEquals("no_credential", noCred.code)

        val configErr = NativeGoogleAuthHelper.mapCredentialError(
            isCancellation = false,
            isNoCredential = false,
            isUnsupported = false,
            isProviderConfigError = false,
            isInterrupted = false,
            isTokenParseError = false,
            rawMessage = "[28444] Developer console is not set up correctly token=secret_jwt_leak",
        )
        assertEquals("error", configErr.status)
        assertEquals("config_error", configErr.code)
        assertFalse(configErr.message.contains("secret_jwt_leak"))

        val networkErr = NativeGoogleAuthHelper.mapCredentialError(
            isCancellation = false,
            isNoCredential = false,
            isUnsupported = false,
            isProviderConfigError = false,
            isInterrupted = false,
            isTokenParseError = false,
            rawMessage = "Network error 7: timeout",
        )
        assertEquals("error", networkErr.status)
        assertEquals("network_error", networkErr.code)

        val fallback = NativeGoogleAuthHelper.mapCredentialError(
            isCancellation = false,
            isNoCredential = false,
            isUnsupported = false,
            isProviderConfigError = false,
            isInterrupted = false,
            isTokenParseError = false,
            rawMessage = "Unexpected internal stack eyJhbGciOiJIUzI1NiJ9.secret",
        )
        assertEquals("error", fallback.status)
        assertEquals("auth_error", fallback.code)
        assertFalse(fallback.message.contains("eyJ"))
    }
}
