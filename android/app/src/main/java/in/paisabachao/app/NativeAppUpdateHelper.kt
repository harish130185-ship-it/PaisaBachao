package `in`.paisabachao.app

/**
 * Pure Kotlin helper for Google Play In-App Updates (flexible flow only).
 * Contains zero Android framework imports so all security boundaries,
 * installer detection, progress math, and error/state mappings are
 * directly verified by JVM unit tests.
 */
object NativeAppUpdateHelper {
    const val UPDATE_BRIDGE_NAME = "PaisaBachaoUpdates"
    const val APP_ORIGIN = "https://${LocalAssetRouter.APP_HOST}"
    const val MAX_BRIDGE_PAYLOAD_LENGTH = 2048
    const val PLAY_STORE_PACKAGE = "com.android.vending"

    const val TYPE_GET_STATUS = "get_status"
    const val TYPE_CHECK_FOR_UPDATE = "check_for_update"
    const val TYPE_START_FLEXIBLE_UPDATE = "start_flexible_update"
    const val TYPE_COMPLETE_UPDATE = "complete_update"

    const val SOURCE_PLAY_STORE = "play_store"
    const val SOURCE_SIDELOADED = "sideloaded"

    const val STATE_IDLE = "idle"
    const val STATE_CHECKING = "checking"
    const val STATE_UP_TO_DATE = "up_to_date"
    const val STATE_AVAILABLE = "available"
    const val STATE_DOWNLOADING = "downloading"
    const val STATE_DOWNLOADED = "downloaded"
    const val STATE_INSTALLING = "installing"
    const val STATE_CANCELLED = "cancelled"
    const val STATE_UNAVAILABLE_SIDELOADED = "unavailable_sideloaded"
    const val STATE_ERROR = "error"

    // Google Play Core InstallErrorCode constants (mirrored to keep this helper pure Kotlin)
    const val ERR_UNKNOWN = -2
    const val ERR_API_NOT_AVAILABLE = -3
    const val ERR_INVALID_REQUEST = -4
    const val ERR_INSTALL_UNAVAILABLE = -5
    const val ERR_INSTALL_NOT_ALLOWED = -6
    const val ERR_DOWNLOAD_NOT_PRESENT = -7
    const val ERR_PLAY_STORE_NOT_FOUND = -9
    const val ERR_APP_NOT_OWNED = -10
    const val ERR_INTERNAL_ERROR = -100

    // Google Play Core InstallStatus constants
    const val STATUS_PENDING = 1
    const val STATUS_DOWNLOADING = 2
    const val STATUS_INSTALLING = 3
    const val STATUS_INSTALLED = 4
    const val STATUS_FAILED = 5
    const val STATUS_CANCELED = 6
    const val STATUS_DOWNLOADED = 11

    const val SIDELOADED_QA_MESSAGE =
        "Google Play updates are unavailable for this sideloaded QA build. Update over USB using adb install -r with the signed APK."

    private val REQUEST_ID_REGEX = Regex("^[A-Za-z0-9_-]{8,80}$")

    private val ALLOWED_REQUEST_TYPES = setOf(
        TYPE_GET_STATUS,
        TYPE_CHECK_FOR_UPDATE,
        TYPE_START_FLEXIBLE_UPDATE,
        TYPE_COMPLETE_UPDATE,
    )

    data class MappedUpdateState(
        val state: String,
        val downloadPercent: Int?,
        val message: String,
    )

    fun isPlayStoreInstaller(installerPackageName: String?): Boolean =
        installerPackageName?.trim() == PLAY_STORE_PACKAGE

    fun resolveInstallSource(installerPackageName: String?): String =
        if (isPlayStoreInstaller(installerPackageName)) SOURCE_PLAY_STORE else SOURCE_SIDELOADED

    fun isAllowedUpdateBridgeOrigin(sourceOrigin: String?, isMainFrame: Boolean): Boolean =
        NativeGoogleAuthHelper.isAllowedAuthBridgeOrigin(sourceOrigin, isMainFrame)

    fun validateUpdateRequest(type: String?, requestId: String?): Boolean {
        val cleanType = type?.trim().orEmpty()
        if (cleanType !in ALLOWED_REQUEST_TYPES) return false
        return REQUEST_ID_REGEX.matches(requestId?.trim().orEmpty())
    }

    fun computeDownloadPercent(bytesDownloaded: Long, totalBytes: Long): Int? {
        if (totalBytes <= 0L) return null
        val safeDownloaded = bytesDownloaded.coerceIn(0L, totalBytes)
        return ((safeDownloaded * 100L) / totalBytes).toInt().coerceIn(0, 100)
    }

    fun classifyInstallErrorCode(errorCode: Int): MappedUpdateState {
        return when (errorCode) {
            ERR_APP_NOT_OWNED,
            ERR_API_NOT_AVAILABLE,
            ERR_PLAY_STORE_NOT_FOUND,
            -> MappedUpdateState(
                state = STATE_UNAVAILABLE_SIDELOADED,
                downloadPercent = null,
                message = SIDELOADED_QA_MESSAGE,
            )

            ERR_INSTALL_NOT_ALLOWED -> MappedUpdateState(
                state = STATE_ERROR,
                downloadPercent = null,
                message = "Update is paused due to device conditions (battery, storage, or an active call). Please retry later.",
            )

            ERR_INSTALL_UNAVAILABLE -> MappedUpdateState(
                state = STATE_ERROR,
                downloadPercent = null,
                message = "Google Play updates are unavailable for this device or account right now.",
            )

            ERR_DOWNLOAD_NOT_PRESENT -> MappedUpdateState(
                state = STATE_ERROR,
                downloadPercent = null,
                message = "The downloaded update was not found. Please check for updates again.",
            )

            ERR_INVALID_REQUEST -> MappedUpdateState(
                state = STATE_ERROR,
                downloadPercent = null,
                message = "Could not start the Play Store update. Please try again.",
            )

            ERR_UNKNOWN,
            ERR_INTERNAL_ERROR,
            -> MappedUpdateState(
                state = STATE_ERROR,
                downloadPercent = null,
                message = "Could not check for updates right now. Check your connection and tap Retry.",
            )

            else -> MappedUpdateState(
                state = STATE_ERROR,
                downloadPercent = null,
                message = "Could not check for updates right now. Please tap Retry.",
            )
        }
    }

    fun mapInstallState(
        statusCode: Int,
        bytesDownloaded: Long,
        totalBytes: Long,
        installErrorCode: Int = 0,
    ): MappedUpdateState {
        return when (statusCode) {
            STATUS_PENDING -> MappedUpdateState(
                state = STATE_DOWNLOADING,
                downloadPercent = 0,
                message = "Preparing update download...",
            )

            STATUS_DOWNLOADING -> MappedUpdateState(
                state = STATE_DOWNLOADING,
                downloadPercent = computeDownloadPercent(bytesDownloaded, totalBytes),
                message = "Downloading update in background...",
            )

            STATUS_DOWNLOADED -> MappedUpdateState(
                state = STATE_DOWNLOADED,
                downloadPercent = 100,
                message = "Update downloaded. Save any open entry, then tap Restart to update.",
            )

            STATUS_INSTALLING -> MappedUpdateState(
                state = STATE_INSTALLING,
                downloadPercent = 100,
                message = "Installing update...",
            )

            STATUS_INSTALLED -> MappedUpdateState(
                state = STATE_UP_TO_DATE,
                downloadPercent = 100,
                message = "Already up to date.",
            )

            STATUS_CANCELED -> MappedUpdateState(
                state = STATE_CANCELLED,
                downloadPercent = null,
                message = "Update cancelled. You can update anytime from Settings.",
            )

            STATUS_FAILED -> {
                if (installErrorCode != 0) {
                    classifyInstallErrorCode(installErrorCode)
                } else {
                    MappedUpdateState(
                        state = STATE_ERROR,
                        downloadPercent = null,
                        message = "Update download failed. Please check your internet connection and tap Retry.",
                    )
                }
            }

            else -> MappedUpdateState(
                state = STATE_IDLE,
                downloadPercent = null,
                message = "",
            )
        }
    }
}
