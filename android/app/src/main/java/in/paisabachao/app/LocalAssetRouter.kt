package `in`.paisabachao.app

/**
 * Pure Kotlin routing policy for the bundled PaisaBachao SPA served over
 * https://appassets.androidplatform.net via WebViewAssetLoader (no file://, no cleartext).
 *
 * Keeps valid main-frame SPA routes serving www/index.html while preserving the original
 * WebView URL (including query parameters and fragments). Existing static assets serve
 * from assets/www/, and missing assets or /api paths return real 404 responses with no
 * HTML fallback.
 */
object LocalAssetRouter {
    const val APP_HOST = "appassets.androidplatform.net"
    const val INDEX_ASSET_PATH = "/www/index.html"

    private val SPA_ROUTES = setOf(
        "/",
        "/about",
        "/contact",
        "/privacy",
        "/delete-account",
        "/terms",
        "/login",
        "/register",
        "/forgot-password",
        "/reset-password",
        "/auth/callback",
        "/app",
        "/app/onboarding",
        "/app/expenses",
        "/app/accounts",
        "/app/goals",
        "/app/bills",
        "/app/reports",
        "/app/grocery",
        "/app/compare",
        "/app/scanner",
        "/app/recharge",
        "/app/offers",
        "/app/wishlist",
        "/app/family",
        "/app/settings",
        "/app/help",
    )

    private val APP_LINK_PATHS = setOf(
        "/auth/callback",
        "/reset-password",
    )

    sealed class RouteDecision {
        /** Request is outside the trusted HTTPS appassets origin; let WebView handle/block it. */
        data object PassThrough : RouteDecision()

        /** Load a bundled asset path (e.g. /www/index.html or /www/assets/app.js); 404 if missing. */
        data class ServeAsset(val assetPath: String) : RouteDecision()

        /** Immediately return HTTP 404 Not Found with no HTML fallback. */
        data object NotFound : RouteDecision()
    }

    fun resolve(
        scheme: String?,
        authority: String?,
        rawPath: String?,
        method: String?,
        isForMainFrame: Boolean,
    ): RouteDecision {
        if (!scheme.equals("https", ignoreCase = true) || !authority.equals(APP_HOST, ignoreCase = true)) {
            return RouteDecision.PassThrough
        }

        val cleanPath = rawPath.orEmpty().substringBefore('?').substringBefore('#')
        if (hasUnsafePathChars(cleanPath)) {
            return RouteDecision.NotFound
        }

        if (cleanPath.isEmpty() || cleanPath == "/") {
            return RouteDecision.ServeAsset(INDEX_ASSET_PATH)
        }

        val path = if (cleanPath.startsWith("/")) cleanPath else "/$cleanPath"

        if (path.startsWith("//")) {
            return RouteDecision.NotFound
        }

        // Never fall back to HTML for API paths, even on main-frame GET.
        if (isApiPath(path)) {
            return RouteDecision.NotFound
        }

        // Direct /www/ requests only serve real bundled files; never SPA-fallback under /www/.
        if (path == "/www" || path == "/www/") {
            return RouteDecision.NotFound
        }
        if (path.startsWith("/www/")) {
            return RouteDecision.ServeAsset(path)
        }

        // Never fall back to HTML for /assets/* paths, even without a file extension.
        if (isAssetsPath(path)) {
            return if (path.endsWith("/")) {
                RouteDecision.NotFound
            } else {
                RouteDecision.ServeAsset("/www$path")
            }
        }

        // Resolve valid main-frame GET SPA routes directly to www/index.html before
        // AssetsPathHandler can log an error or return a non-null response with null data.
        val isGet = method.equals("GET", ignoreCase = true)
        if (isForMainFrame && isGet && normalizeRoutePath(path) in SPA_ROUTES) {
            return RouteDecision.ServeAsset(INDEX_ASSET_PATH)
        }

        if (path.endsWith("/")) {
            return RouteDecision.NotFound
        }

        return RouteDecision.ServeAsset("/www$path")
    }

    /**
     * WebViewAssetLoader.AssetsPathHandler returns a non-null WebResourceResponse(null, null, null)
     * when an asset does not exist. Only treat a response as usable when its InputStream is non-null.
     */
    fun isUsableResponse(hasResponse: Boolean, hasDataStream: Boolean): Boolean =
        hasResponse && hasDataStream

    /**
     * Strictly validates an incoming Android App Link URI and returns the normalized
     * internal SPA route (/auth/callback or /reset-password), or null if rejected.
     */
    fun resolveAppLinkPath(
        scheme: String?,
        host: String?,
        rawPath: String?,
        expectedHost: String,
    ): String? {
        if (!scheme.equals("https", ignoreCase = true)) return null
        val cleanHost = host?.trim()?.lowercase() ?: return null
        val cleanExpected = expectedHost.trim().lowercase()
        if (cleanExpected.isEmpty() || cleanHost != cleanExpected) return null
        if (cleanHost == APP_HOST) return null

        val pathOnly = rawPath?.substringBefore('?')?.substringBefore('#') ?: return null
        if (hasUnsafePathChars(pathOnly) || pathOnly.startsWith("//")) return null

        val normalized = normalizeRoutePath(pathOnly)
        return if (normalized in APP_LINK_PATHS) normalized else null
    }

    private fun hasUnsafePathChars(path: String): Boolean {
        if (path.contains('\u0000') || path.contains('\\') || path.contains('\r') || path.contains('\n')) {
            return true
        }
        val lower = path.lowercase()
        if (lower.contains("%2e") || lower.contains("%2f") || lower.contains("%5c") || lower.contains("%00")) {
            return true
        }
        return path.split('/').any { it == ".." || it == "." }
    }

    private fun isApiPath(path: String): Boolean {
        val lower = path.lowercase()
        return lower == "/api" || lower.startsWith("/api/")
    }

    private fun isAssetsPath(path: String): Boolean {
        val lower = path.lowercase()
        return lower == "/assets" || lower.startsWith("/assets/")
    }

    private fun normalizeRoutePath(path: String): String {
        val trimmed = if (path.length > 1) path.trimEnd('/') else path
        return if (trimmed.isEmpty()) "/" else trimmed
    }
}
