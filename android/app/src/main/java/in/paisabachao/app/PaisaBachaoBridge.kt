package `in`.paisabachao.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Restricted JavaScript bridge exposed ONLY on the trusted bundled app origin.
 * Never exposes raw notification text or unapproved device data.
 */
class PaisaBachaoBridge(
    private val context: Context,
    private val store: SuggestionStore,
    private val isVoiceAvailable: () -> Boolean = { false },
    private val onStartVoice: (String, String?) -> Boolean = { _, _ -> false },
    private val onStopVoice: () -> Unit = {},
    private val onGetVoiceDiagnostics: () -> String = { "{}" },
    private val onSpeakText: (String, String) -> Boolean = { _, _ -> false },
    private val onStopSpeaking: () -> Unit = {},
    private val onRequestNotificationPermission: () -> Boolean = { false },
    private val isNativeGoogleAuthAvailable: () -> Boolean = { false },
    private val isNativeGoogleAuthConfigured: () -> Boolean = { false },
    private val isNativeAppUpdateAvailable: () -> Boolean = { false },
    private val onSaveOrShareFile: (String, String, String, String, String) -> Boolean = { _, _, _, _, _ -> false },
    private val onExportPdfFromReport: (String, String, String, String) -> Boolean = { _, _, _, _ -> false },
    private val onPrintHtmlDocument: (String, String) -> Boolean = { _, _ -> false },
    private val onShareText: (String, String) -> Boolean = { _, _ -> false },
) {
    @JavascriptInterface
    fun saveOrShareFileBase64(
        requestId: String?,
        fileName: String?,
        mimeType: String?,
        base64Data: String?,
        action: String?,
    ): Boolean = onSaveOrShareFile(
        requestId?.trim().orEmpty(),
        fileName?.trim().orEmpty(),
        mimeType?.trim().orEmpty(),
        base64Data.orEmpty(),
        action?.trim().orEmpty().ifEmpty { "save" },
    )

    @JavascriptInterface
    fun exportPdfFromReport(
        requestId: String?,
        fileName: String?,
        reportJson: String?,
        action: String?,
    ): Boolean = onExportPdfFromReport(
        requestId?.trim().orEmpty(),
        fileName?.trim().orEmpty(),
        reportJson.orEmpty(),
        action?.trim().orEmpty().ifEmpty { "save" },
    )

    @JavascriptInterface
    fun printHtmlDocument(jobName: String?, html: String?): Boolean =
        onPrintHtmlDocument(jobName?.trim().orEmpty(), html.orEmpty())

    @JavascriptInterface
    fun shareText(title: String?, text: String?): Boolean =
        onShareText(title?.trim().orEmpty(), text.orEmpty())

    /**
     * Write-only native clipboard copy for trusted bundled origin.
     * Never reads or inspects existing clipboard contents.
     */
    @JavascriptInterface
    fun copyText(label: String?, text: String?): Boolean {
        val value = text.orEmpty()
        if (value.isEmpty()) return false
        val cleanLabel = label?.trim().orEmpty().ifEmpty { "PaisaBachao" }.take(64)
        val writeBlock = {
            try {
                val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                if (cm == null) {
                    false
                } else {
                    cm.setPrimaryClip(ClipData.newPlainText(cleanLabel, value))
                    true
                }
            } catch (_: Exception) {
                false
            }
        }
        if (Looper.myLooper() == Looper.getMainLooper()) {
            return writeBlock()
        }
        val ok = AtomicBoolean(false)
        val latch = CountDownLatch(1)
        Handler(Looper.getMainLooper()).post {
            try {
                ok.set(writeBlock())
            } finally {
                latch.countDown()
            }
        }
        return try {
            latch.await(1500L, TimeUnit.MILLISECONDS) && ok.get()
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            false
        }
    }

    @JavascriptInterface
    fun isNativeVoiceAvailable(): Boolean = isVoiceAvailable()

    @JavascriptInterface
    fun startVoiceRecognition(localeTag: String?): Boolean =
        onStartVoice(localeTag?.trim().orEmpty().ifEmpty { "en-IN" }, null)

    @JavascriptInterface
    fun startVoiceRecognitionSession(localeTag: String?, clientSessionId: String?): Boolean =
        onStartVoice(
            localeTag?.trim().orEmpty().ifEmpty { "en-IN" },
            clientSessionId?.trim()?.takeIf { it.isNotEmpty() },
        )

    @JavascriptInterface
    fun getVoiceDiagnostics(): String = onGetVoiceDiagnostics()

    @JavascriptInterface
    fun openAppDetailsSettings(): Boolean {
        return try {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.fromParts("package", context.packageName, null)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun stopVoiceRecognition(): Boolean {
        onStopVoice()
        return true
    }

    @JavascriptInterface
    fun speakText(text: String?, localeTag: String?): Boolean {
        val clean = text?.trim().orEmpty()
        if (clean.isEmpty()) return false
        return onSpeakText(clean, localeTag?.trim().orEmpty().ifEmpty { "en-IN" })
    }

    @JavascriptInterface
    fun stopSpeaking(): Boolean {
        onStopSpeaking()
        return true
    }
    @JavascriptInterface
    fun getBridgeInfo(): String {
        val obj = JSONObject()
        obj.put("platform", "android")
        obj.put("version", 5)
        obj.put("hostedOrigin", BuildConfig.HOSTED_WEB_ORIGIN)
        obj.put("appVersionName", BuildConfig.VERSION_NAME)
        obj.put("appVersionCode", BuildConfig.VERSION_CODE)
        obj.put("nativeGoogleAuthAvailable", isNativeGoogleAuthAvailable())
        obj.put("nativeGoogleAuthConfigured", isNativeGoogleAuthConfigured())
        obj.put("nativeAppUpdateAvailable", isNativeAppUpdateAvailable())
        obj.put("notificationAccessGranted", isNotificationAccessGranted(context))
        obj.put("disclosureConsented", store.isDisclosureConsented())
        obj.put("listenerEnabled", store.isListenerEnabled())
        obj.put("selectedSourceIds", JSONArray(store.getSelectedSources().toList()))
        obj.put("pendingCount", store.getPendingCount())
        return obj.toString()
    }

    @JavascriptInterface
    fun getNotificationStatus(): String = AppNotificationManager.getStatusJson(context)

    @JavascriptInterface
    fun requestNotificationPermission(): Boolean = onRequestNotificationPermission()

    @JavascriptInterface
    fun openAppNotificationSettings(): Boolean {
        return try {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                    putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            } else {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.fromParts("package", context.packageName, null)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            }
            context.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun setDeviceNotificationsConfig(scopeId: String?, alertsEnabled: Boolean, hideAmounts: Boolean): Boolean {
        AppNotificationManager.updateConfig(context, scopeId ?: "", alertsEnabled, hideAmounts)
        return true
    }

    @JavascriptInterface
    fun showLocalNotification(
        scopeId: String?,
        dedupeKey: String?,
        channelKey: String?,
        title: String?,
        body: String?,
        route: String?,
        isTest: Boolean,
        stableIdKey: String?,
    ): Boolean {
        return AppNotificationManager.showNotificationIfAllowed(
            context = context,
            scopeId = scopeId ?: "",
            dedupeKey = dedupeKey ?: "",
            channelKey = channelKey,
            title = title ?: "",
            body = body ?: "",
            route = route,
            isTest = isTest,
            stableIdKey = stableIdKey,
        )
    }

    @JavascriptInterface
    fun syncScheduledBillReminders(scopeId: String?, billsJson: String?): Boolean {
        return AppNotificationManager.syncScheduledBills(context, scopeId ?: "", billsJson ?: "[]")
    }

    @JavascriptInterface
    fun clearDeviceNotificationsForScope(scopeId: String?): Boolean {
        AppNotificationManager.clearScopeNotifications(context, scopeId ?: "")
        return true
    }

    @JavascriptInterface
    fun setDisclosureConsented(consented: Boolean): Boolean {
        store.setDisclosureConsented(consented)
        return true
    }

    @JavascriptInterface
    fun setListenerEnabled(enabled: Boolean): Boolean {
        store.setListenerEnabled(enabled)
        return true
    }

    @JavascriptInterface
    fun setSelectedSources(jsonArray: String?): Boolean {
        return try {
            val arr = JSONArray(jsonArray ?: "[]")
            val next = mutableSetOf<String>()
            for (i in 0 until arr.length()) {
                val id = arr.optString(i)
                if (id in SupportedPaymentSources.VALID_IDS) {
                    next.add(id)
                }
            }
            store.setSelectedSources(next)
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun setActiveProfileScope(scopeId: String?): Boolean {
        store.setActiveScopeId(scopeId ?: "")
        return true
    }

    @JavascriptInterface
    fun openNotificationAccessSettings(): Boolean {
        return try {
            val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun openExternalAuthUrl(url: String?): Boolean {
        val raw = url?.trim().orEmpty()
        if (raw.isEmpty()) return false
        return try {
            val uri = Uri.parse(raw)
            if (uri.scheme?.lowercase() != "https") return false
            if (uri.host.isNullOrBlank()) return false
            if (uri.host.equals("appassets.androidplatform.net", ignoreCase = true)) return false

            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                addCategory(Intent.CATEGORY_BROWSABLE)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun peekPendingSuggestions(expectedScopeId: String?): String =
        store.peekPendingAsJson(expectedScopeId ?: "")

    @JavascriptInterface
    fun ackPendingSuggestions(expectedScopeId: String?, idsJson: String?): Boolean {
        val cleanScope = expectedScopeId?.trim().orEmpty()
        if (cleanScope.isEmpty()) return false
        return try {
            val arr = JSONArray(idsJson ?: "[]")
            val ids = mutableSetOf<String>()
            for (i in 0 until arr.length()) {
                val id = arr.optString(i).trim()
                if (id.isNotEmpty()) ids.add(id)
            }
            store.ackPendingIds(cleanScope, ids)
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun drainPendingSuggestions(): String = store.drainPendingAsJson()

    @JavascriptInterface
    fun clearPendingSuggestions(): Boolean {
        store.clearPending()
        return true
    }

    @JavascriptInterface
    fun clearPendingSuggestionsForScope(scopeId: String?): Boolean {
        val clean = scopeId?.trim().orEmpty()
        if (clean.isEmpty()) return false
        store.clearPending(clean)
        return true
    }

    companion object {
        fun isNotificationAccessGranted(context: Context): Boolean {
            return try {
                val flat = Settings.Secure.getString(
                    context.contentResolver,
                    "enabled_notification_listeners",
                ) ?: return false
                val target = ComponentName(context, PaymentNotificationListenerService::class.java)
                flat.split(":").any { entry ->
                    val component = ComponentName.unflattenFromString(entry)
                    component != null &&
                        component.packageName == target.packageName &&
                        component.className == target.className
                }
            } catch (_: Exception) {
                false
            }
        }
    }
}
