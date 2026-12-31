package `in`.paisabachao.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalAssetRouterTest {
    private val host = LocalAssetRouter.APP_HOST

    private val existingBundleAssets = setOf(
        "/www/index.html",
        "/www/icon.svg",
        "/www/manifest.json",
        "/www/sw.js",
        "/www/assets/index-DdYZJL46.js",
        "/www/assets/index-K-SDSgZG.css",
    )

    /**
     * Simulates MainActivity.shouldInterceptRequest using AssetsPathHandler semantics:
     * missing assets return a non-null response object whose data stream is null.
     */
    private fun simulateIntercept(
        scheme: String? = "https",
        authority: String? = host,
        rawPath: String?,
        method: String? = "GET",
        isForMainFrame: Boolean = true,
        bundleAssets: Set<String> = existingBundleAssets,
    ): String {
        return when (
            val decision = LocalAssetRouter.resolve(
                scheme = scheme,
                authority = authority,
                rawPath = rawPath,
                method = method,
                isForMainFrame = isForMainFrame,
            )
        ) {
            LocalAssetRouter.RouteDecision.PassThrough -> "PASS_THROUGH"
            LocalAssetRouter.RouteDecision.NotFound -> "404"
            is LocalAssetRouter.RouteDecision.ServeAsset -> {
                val hasResponse = true // AssetsPathHandler always returns non-null WebResourceResponse
                val hasDataStream = decision.assetPath in bundleAssets
                if (LocalAssetRouter.isUsableResponse(hasResponse, hasDataStream)) {
                    "200:${decision.assetPath}"
                } else {
                    "404"
                }
            }
        }
    }

    @Test
    fun servesIndexHtmlForRootAndValidSpaRoutes() {
        val mainFrameRoutes = listOf(
            "/",
            "",
            "/app",
            "/app/",
            "/app/onboarding",
            "/app/expenses",
            "/app/expenses/",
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
            "/login",
            "/register",
            "/forgot-password",
            "/reset-password",
            "/reset-password/",
            "/auth/callback",
            "/auth/callback/",
            "/about",
            "/contact",
            "/privacy",
            "/delete-account",
            "/terms",
        )
        for (route in mainFrameRoutes) {
            assertEquals(
                "Expected www/index.html for main-frame route: $route",
                "200:/www/index.html",
                simulateIntercept(rawPath = route, method = "GET", isForMainFrame = true),
            )
        }
    }

    @Test
    fun preservesSpaRoutingWhenQueryOrFragmentPresent() {
        val routesWithQueryOrFragment = listOf(
            "/app?action=voice",
            "/app?action=add",
            "/app/expenses?tab=review",
            "/auth/callback?code=sample-code&state=sample-state",
            "/auth/callback#access_token=sample-token&type=signup",
            "/reset-password?code=sample-reset-code",
            "/reset-password#access_token=sample-token&type=recovery",
        )
        for (route in routesWithQueryOrFragment) {
            assertEquals(
                "Expected www/index.html for route with query/fragment: $route",
                "200:/www/index.html",
                simulateIntercept(rawPath = route, method = "GET", isForMainFrame = true),
            )
            // When Android Uri.getPath() strips query/fragment beforehand:
            val pathOnly = route.substringBefore('?').substringBefore('#')
            assertEquals(
                "Expected www/index.html for stripped Uri.path: $pathOnly",
                "200:/www/index.html",
                simulateIntercept(rawPath = pathOnly, method = "GET", isForMainFrame = true),
            )
        }
    }

    @Test
    fun rootServesIndexForSubresourceFetchSuchAsServiceWorkerPrecache() {
        assertEquals(
            "200:/www/index.html",
            simulateIntercept(rawPath = "/", method = "GET", isForMainFrame = false),
        )
        assertEquals(
            "200:/www/index.html",
            simulateIntercept(rawPath = "/index.html", method = "GET", isForMainFrame = false),
        )
        assertEquals(
            "200:/www/index.html",
            simulateIntercept(rawPath = "/www/index.html", method = "GET", isForMainFrame = false),
        )
    }

    @Test
    fun servesExistingStaticJsCssIconsManifestAndSw() {
        assertEquals(
            "200:/www/assets/index-DdYZJL46.js",
            simulateIntercept(rawPath = "/assets/index-DdYZJL46.js", isForMainFrame = false),
        )
        assertEquals(
            "200:/www/assets/index-K-SDSgZG.css",
            simulateIntercept(rawPath = "/assets/index-K-SDSgZG.css", isForMainFrame = false),
        )
        assertEquals(
            "200:/www/icon.svg",
            simulateIntercept(rawPath = "/icon.svg", isForMainFrame = false),
        )
        assertEquals(
            "200:/www/manifest.json",
            simulateIntercept(rawPath = "/manifest.json", isForMainFrame = false),
        )
        assertEquals(
            "200:/www/sw.js",
            simulateIntercept(rawPath = "/sw.js", isForMainFrame = false),
        )
    }

    @Test
    fun returnsReal404ForMissingStaticFilesAndNeverFallsBackToHtml() {
        val missingPaths = listOf(
            "/assets/missing.js",
            "/assets/missing.css",
            "/assets/missing-no-ext",
            "/assets/",
            "/favicon.ico",
            "/missing.png",
            "/app/missing.js",
            "/app/expenses/missing.css",
            "/auth/callback/missing.js",
            "/www/missing.js",
            "/www/app",
            "/www/",
            "/www",
            "/unknown-route",
            "/app/unknown-route",
        )
        for (path in missingPaths) {
            assertEquals(
                "Expected 404 (main frame) for missing path: $path",
                "404",
                simulateIntercept(rawPath = path, method = "GET", isForMainFrame = true),
            )
            assertEquals(
                "Expected 404 (subresource) for missing path: $path",
                "404",
                simulateIntercept(rawPath = path, method = "GET", isForMainFrame = false),
            )
        }
    }

    @Test
    fun returnsImmediate404ForApiPathsEvenOnMainFrameGet() {
        val apiPaths = listOf(
            "/api",
            "/api/",
            "/api/providers/status",
            "/api/backup/status",
            "/API/contact",
            "/api/unknown",
        )
        for (path in apiPaths) {
            assertEquals(
                LocalAssetRouter.RouteDecision.NotFound,
                LocalAssetRouter.resolve("https", host, path, "GET", isForMainFrame = true),
            )
            assertEquals(
                "404",
                simulateIntercept(rawPath = path, method = "GET", isForMainFrame = true),
            )
            assertEquals(
                "404",
                simulateIntercept(rawPath = path, method = "GET", isForMainFrame = false),
            )
        }
    }

    @Test
    fun doesNotServeSpaFallbackForNonMainFrameOrNonGetRequests() {
        assertEquals(
            "404",
            simulateIntercept(rawPath = "/app", method = "GET", isForMainFrame = false),
        )
        assertEquals(
            "404",
            simulateIntercept(rawPath = "/app/expenses", method = "GET", isForMainFrame = false),
        )
        assertEquals(
            "404",
            simulateIntercept(rawPath = "/app", method = "POST", isForMainFrame = true),
        )
        assertEquals(
            "404",
            simulateIntercept(rawPath = "/auth/callback", method = "HEAD", isForMainFrame = true),
        )
    }

    @Test
    fun rejectsNonNullResponseWithNullDataStream() {
        assertFalse(LocalAssetRouter.isUsableResponse(hasResponse = true, hasDataStream = false))
        assertFalse(LocalAssetRouter.isUsableResponse(hasResponse = false, hasDataStream = false))
        assertFalse(LocalAssetRouter.isUsableResponse(hasResponse = false, hasDataStream = true))
        assertTrue(LocalAssetRouter.isUsableResponse(hasResponse = true, hasDataStream = true))

        // Even if index.html itself is missing/unreadable, return 404 rather than null-data response.
        assertEquals(
            "404",
            simulateIntercept(rawPath = "/app", method = "GET", isForMainFrame = true, bundleAssets = emptySet()),
        )
    }

    @Test
    fun enforcesHttpsAppAssetsOriginAndBlocksPathTraversal() {
        assertEquals(
            "PASS_THROUGH",
            simulateIntercept(scheme = "http", authority = host, rawPath = "/app"),
        )
        assertEquals(
            "PASS_THROUGH",
            simulateIntercept(scheme = "https", authority = "paisabachao.railplus.in", rawPath = "/app"),
        )
        assertEquals(
            "PASS_THROUGH",
            simulateIntercept(scheme = "https", authority = "$host:8443", rawPath = "/app"),
        )
        assertEquals(
            "PASS_THROUGH",
            simulateIntercept(scheme = "https", authority = "user@$host", rawPath = "/app"),
        )

        val unsafePaths = listOf(
            "/../etc/passwd",
            "/app/../../secret",
            "/app/%2e%2e/secret",
            "/app/%2Fsecret",
            "/app\\secret",
            "//evil.example/app",
            "/app/\u0000",
            "/app/./expenses",
        )
        for (path in unsafePaths) {
            assertEquals(
                "Expected 404 for unsafe path: $path",
                "404",
                simulateIntercept(rawPath = path, method = "GET", isForMainFrame = true),
            )
        }
    }

    @Test
    fun validatesHttpsAppLinksStrictlyForAuthCallbackAndResetPassword() {
        val expected = "paisabachao.railplus.in"
        assertEquals(
            "/auth/callback",
            LocalAssetRouter.resolveAppLinkPath("https", expected, "/auth/callback", expected),
        )
        assertEquals(
            "/auth/callback",
            LocalAssetRouter.resolveAppLinkPath("https", expected, "/auth/callback/", expected),
        )
        assertEquals(
            "/reset-password",
            LocalAssetRouter.resolveAppLinkPath("HTTPS", "PAISABACHAO.RAILPLUS.IN", "/reset-password", expected),
        )
        assertEquals(
            "/reset-password",
            LocalAssetRouter.resolveAppLinkPath("https", expected, "/reset-password/", expected),
        )

        val rejected = listOf(
            Triple("http", expected, "/auth/callback"),
            Triple("https", "evil.example", "/auth/callback"),
            Triple("https", host, "/auth/callback"),
            Triple("https", expected, "/auth/callback-evil"),
            Triple("https", expected, "/auth/callback/extra"),
            Triple("https", expected, "/login"),
            Triple("https", expected, "/../reset-password"),
            Triple("https", expected, "/%2e%2e/auth/callback"),
            Triple("https", expected, "//evil.example/auth/callback"),
        )
        for ((scheme, linkHost, path) in rejected) {
            assertEquals(
                "Expected null for App Link $scheme://$linkHost$path",
                null,
                LocalAssetRouter.resolveAppLinkPath(scheme, linkHost, path, expected),
            )
        }
    }
}
