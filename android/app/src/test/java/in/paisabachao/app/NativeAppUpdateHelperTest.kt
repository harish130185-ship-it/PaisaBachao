package `in`.paisabachao.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NativeAppUpdateHelperTest {
    @Test
    fun detectsPlayStoreVersusSideloadedInstallers() {
        assertTrue(NativeAppUpdateHelper.isPlayStoreInstaller("com.android.vending"))
        assertEquals(
            NativeAppUpdateHelper.SOURCE_PLAY_STORE,
            NativeAppUpdateHelper.resolveInstallSource("com.android.vending"),
        )

        val sideloaded = listOf(
            null,
            "",
            "com.google.android.packageinstaller",
            "com.android.shell",
            "com.miui.packageinstaller",
        )
        for (installer in sideloaded) {
            assertFalse("Expected sideloaded for $installer", NativeAppUpdateHelper.isPlayStoreInstaller(installer))
            assertEquals(
                NativeAppUpdateHelper.SOURCE_SIDELOADED,
                NativeAppUpdateHelper.resolveInstallSource(installer),
            )
        }
    }

    @Test
    fun restrictsUpdateBridgeToExactAppOriginMainFrame() {
        assertTrue(
            NativeAppUpdateHelper.isAllowedUpdateBridgeOrigin(
                "https://appassets.androidplatform.net",
                isMainFrame = true,
            ),
        )
        assertFalse(
            NativeAppUpdateHelper.isAllowedUpdateBridgeOrigin(
                "https://appassets.androidplatform.net",
                isMainFrame = false,
            ),
        )
        assertFalse(
            NativeAppUpdateHelper.isAllowedUpdateBridgeOrigin(
                "https://paisabachao.railplus.in",
                isMainFrame = true,
            ),
        )
        assertFalse(
            NativeAppUpdateHelper.isAllowedUpdateBridgeOrigin(
                "http://appassets.androidplatform.net",
                isMainFrame = true,
            ),
        )
    }

    @Test
    fun validatesUpdateRequestTypesAndRequestIds() {
        assertTrue(NativeAppUpdateHelper.validateUpdateRequest("get_status", "req_12345678"))
        assertTrue(NativeAppUpdateHelper.validateUpdateRequest("check_for_update", "abcd1234efgh"))
        assertTrue(NativeAppUpdateHelper.validateUpdateRequest("start_flexible_update", "req-87654321"))
        assertTrue(NativeAppUpdateHelper.validateUpdateRequest("complete_update", "req_complete_1"))

        assertFalse(NativeAppUpdateHelper.validateUpdateRequest("install_apk", "req_12345678"))
        assertFalse(NativeAppUpdateHelper.validateUpdateRequest("download_url", "req_12345678"))
        assertFalse(NativeAppUpdateHelper.validateUpdateRequest("get_status", "short"))
        assertFalse(NativeAppUpdateHelper.validateUpdateRequest("get_status", "bad id space"))
    }

    @Test
    fun computesSafeDownloadProgressPercentage() {
        assertNull(NativeAppUpdateHelper.computeDownloadPercent(0L, 0L))
        assertNull(NativeAppUpdateHelper.computeDownloadPercent(100L, -1L))
        assertEquals(0, NativeAppUpdateHelper.computeDownloadPercent(0L, 1000L))
        assertEquals(42, NativeAppUpdateHelper.computeDownloadPercent(425L, 1000L))
        assertEquals(100, NativeAppUpdateHelper.computeDownloadPercent(1500L, 1000L))
        assertEquals(0, NativeAppUpdateHelper.computeDownloadPercent(-50L, 1000L))
    }

    @Test
    fun classifiesSideloadedAndPlayInstallErrorCodesGracefully() {
        for (code in listOf(
            NativeAppUpdateHelper.ERR_APP_NOT_OWNED,
            NativeAppUpdateHelper.ERR_API_NOT_AVAILABLE,
            NativeAppUpdateHelper.ERR_PLAY_STORE_NOT_FOUND,
        )) {
            val mapped = NativeAppUpdateHelper.classifyInstallErrorCode(code)
            assertEquals(NativeAppUpdateHelper.STATE_UNAVAILABLE_SIDELOADED, mapped.state)
            assertTrue(mapped.message.contains("adb install -r"))
        }

        val notAllowed = NativeAppUpdateHelper.classifyInstallErrorCode(NativeAppUpdateHelper.ERR_INSTALL_NOT_ALLOWED)
        assertEquals(NativeAppUpdateHelper.STATE_ERROR, notAllowed.state)
        assertTrue(notAllowed.message.contains("retry", ignoreCase = true))

        val unknown = NativeAppUpdateHelper.classifyInstallErrorCode(-999)
        assertEquals(NativeAppUpdateHelper.STATE_ERROR, unknown.state)
    }

    @Test
    fun mapsPlayInstallStatusesAcrossFullFlexibleLifecycle() {
        val pending = NativeAppUpdateHelper.mapInstallState(NativeAppUpdateHelper.STATUS_PENDING, 0L, 0L)
        assertEquals(NativeAppUpdateHelper.STATE_DOWNLOADING, pending.state)
        assertEquals(0, pending.downloadPercent)

        val downloading = NativeAppUpdateHelper.mapInstallState(NativeAppUpdateHelper.STATUS_DOWNLOADING, 512L, 1024L)
        assertEquals(NativeAppUpdateHelper.STATE_DOWNLOADING, downloading.state)
        assertEquals(50, downloading.downloadPercent)

        val downloaded = NativeAppUpdateHelper.mapInstallState(NativeAppUpdateHelper.STATUS_DOWNLOADED, 1024L, 1024L)
        assertEquals(NativeAppUpdateHelper.STATE_DOWNLOADED, downloaded.state)
        assertEquals(100, downloaded.downloadPercent)
        assertTrue(downloaded.message.contains("Restart to update"))

        val canceled = NativeAppUpdateHelper.mapInstallState(NativeAppUpdateHelper.STATUS_CANCELED, 0L, 1024L)
        assertEquals(NativeAppUpdateHelper.STATE_CANCELLED, canceled.state)

        val installed = NativeAppUpdateHelper.mapInstallState(NativeAppUpdateHelper.STATUS_INSTALLED, 1024L, 1024L)
        assertEquals(NativeAppUpdateHelper.STATE_UP_TO_DATE, installed.state)

        val failedNotOwned = NativeAppUpdateHelper.mapInstallState(
            NativeAppUpdateHelper.STATUS_FAILED,
            0L,
            0L,
            NativeAppUpdateHelper.ERR_APP_NOT_OWNED,
        )
        assertEquals(NativeAppUpdateHelper.STATE_UNAVAILABLE_SIDELOADED, failedNotOwned.state)
    }
}
