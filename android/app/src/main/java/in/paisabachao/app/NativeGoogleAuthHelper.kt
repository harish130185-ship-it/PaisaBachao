package `in`.paisabachao.app

import java.security.MessageDigest
import java.security.SecureRandom

/**
 * Pure Kotlin helper for native Google Sign-In via Android Credential Manager.
 * Contains no Android framework dependencies so all security invariants
 * (nonce hashing, origin restriction, request validation, error mapping)
 * can be verified directly by JVM unit tests.
 *
 * Security notes:
 * - Never log rawNonce, hashedNonce, or Google ID tokens.
 * - Pass hashedNonce (SHA-256 lowercase hex) to Google Credential Manager.
 * - Pass rawNonce to Supabase Auth signInWithIdToken (keeps nonce validation enabled).
 */
object NativeGoogleAuthHelper {
    const val AUTH_BRIDGE_NAME = "PaisaBachaoAuth"
    const val APP_ORIGIN = "https://${LocalAssetRouter.APP_HOST}"
    const val MAX_BRIDGE_PAYLOAD_LENGTH = 4096

    const val TYPE_GOOGLE_SIGN_IN = "google_sign_in"
    const val TYPE_GOOGLE_SIGN_OUT = "google_sign_out"
    const val TYPE_PING = "ping"

    private val GOOGLE_WEB_CLIENT_ID_REGEX =
        Regex("^[0-9]+-[A-Za-z0-9_-]+\\.apps\\.googleusercontent\\.com$")
    private val REQUEST_ID_REGEX = Regex("^[A-Za-z0-9_-]{8,80}$")

    private val ALLOWED_REQUEST_TYPES = setOf(
        TYPE_GOOGLE_SIGN_IN,
        TYPE_GOOGLE_SIGN_OUT,
        TYPE_PING,
    )

    private val secureRandom = SecureRandom()

    data class NoncePair(
        val rawNonce: String,
        val hashedNonce: String,
    )

    data class MappedAuthError(
        val status: String,
        val code: String,
        val message: String,
    )

    fun generateNoncePair(random: SecureRandom = secureRandom): NoncePair {
        val rawBytes = ByteArray(32)
        random.nextBytes(rawBytes)
        val rawNonce = bytesToLowerHex(rawBytes)
        val hashedNonce = sha256Hex(rawNonce)
        return NoncePair(rawNonce = rawNonce, hashedNonce = hashedNonce)
    }

    fun sha256Hex(input: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(input.toByteArray(Charsets.UTF_8))
        return bytesToLowerHex(digest)
    }

    fun isValidGoogleWebClientId(clientId: String?): Boolean {
        val clean = clientId?.trim().orEmpty()
        if (clean.isEmpty()) return false
        return GOOGLE_WEB_CLIENT_ID_REGEX.matches(clean)
    }

    /**
     * Enforces strict exact-origin and main-frame verification for the auth WebMessageListener.
     */
    fun isAllowedAuthBridgeOrigin(sourceOrigin: String?, isMainFrame: Boolean): Boolean {
        if (!isMainFrame) return false
        val normalized = sourceOrigin?.trim()?.lowercase() ?: return false
        return normalized == APP_ORIGIN
    }

    /**
     * Checks that a WebView URL belongs strictly to the bundled HTTPS app origin.
     */
    fun isAppOriginUrl(url: String?): Boolean {
        val clean = url?.trim()?.lowercase() ?: return false
        return clean == APP_ORIGIN ||
            clean.startsWith("$APP_ORIGIN/") ||
            clean.startsWith("$APP_ORIGIN?") ||
            clean.startsWith("$APP_ORIGIN#")
    }

    fun isValidRequestId(requestId: String?): Boolean {
        val clean = requestId?.trim().orEmpty()
        return REQUEST_ID_REGEX.matches(clean)
    }

    fun validateBridgeRequest(type: String?, requestId: String?): Boolean {
        val cleanType = type?.trim().orEmpty()
        if (cleanType !in ALLOWED_REQUEST_TYPES) return false
        return isValidRequestId(requestId)
    }

    fun mapCredentialError(
        isCancellation: Boolean,
        isNoCredential: Boolean,
        isUnsupported: Boolean,
        isProviderConfigError: Boolean,
        isInterrupted: Boolean,
        isTokenParseError: Boolean,
        errorType: String? = null,
        rawMessage: String? = null,
    ): MappedAuthError {
        val combined = "${errorType.orEmpty()} ${rawMessage.orEmpty()}".lowercase()

        if (isCancellation ||
            combined.contains("user_canceled") ||
            combined.contains("cancelled") ||
            combined.contains("canceled")
        ) {
            return MappedAuthError(
                status = "cancelled",
                code = "cancelled",
                message = "Google sign-in was cancelled.",
            )
        }

        if (isNoCredential || combined.contains("no credential")) {
            return MappedAuthError(
                status = "error",
                code = "no_credential",
                message = "No Google account found on this device. Add a Google account in Android Settings, or continue with Email or Guest Mode.",
            )
        }

        if (isUnsupported) {
            return MappedAuthError(
                status = "error",
                code = "unsupported",
                message = "Native Google sign-in is unavailable on this device. Please update Google Play Services or use Email sign-in.",
            )
        }

        if (isProviderConfigError) {
            return MappedAuthError(
                status = "error",
                code = "provider_unavailable",
                message = "Google Play Services sign-in is unavailable right now. Please update Google Play Services or try again.",
            )
        }

        if (isInterrupted) {
            return MappedAuthError(
                status = "error",
                code = "interrupted",
                message = "Google sign-in was interrupted. Please tap Retry.",
            )
        }

        if (isTokenParseError) {
            return MappedAuthError(
                status = "error",
                code = "invalid_token",
                message = "Could not verify your Google account response. Please tap Retry.",
            )
        }

        if (combined.contains("28444") ||
            combined.contains("developer console") ||
            combined.contains("developer error") ||
            combined.contains("10:") ||
            combined.contains("caller is not authorized") ||
            combined.contains("missing or invalid") ||
            combined.contains("reauth")
        ) {
            return MappedAuthError(
                status = "error",
                code = "config_error",
                message = "Google sign-in configuration needs attention for this app build. Please contact support or continue with Email or Guest Mode.",
            )
        }

        if (combined.contains("network") ||
            combined.contains("timeout") ||
            combined.contains("connection") ||
            combined.contains("offline") ||
            combined.contains("7:")
        ) {
            return MappedAuthError(
                status = "error",
                code = "network_error",
                message = "Check your internet connection and tap Retry to sign in with Google.",
            )
        }

        return MappedAuthError(
            status = "error",
            code = "auth_error",
            message = "Could not complete Google sign-in. Please tap Retry or continue with Email or Guest Mode.",
        )
    }

    private fun bytesToLowerHex(bytes: ByteArray): String {
        val hexChars = "0123456789abcdef"
        val out = CharArray(bytes.size * 2)
        for (i in bytes.indices) {
            val v = bytes[i].toInt() and 0xFF
            out[i * 2] = hexChars[v ushr 4]
            out[i * 2 + 1] = hexChars[v and 0x0F]
        }
        return String(out)
    }
}
