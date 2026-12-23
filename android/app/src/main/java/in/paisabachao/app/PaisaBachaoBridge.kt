package `in`.paisabachao.app

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject

/**
 * Restricted JavaScript bridge exposed ONLY on the trusted bundled app origin.
 * Never exposes raw notification text or unapproved device data.
 */
class PaisaBachaoBridge(
    private val context: Context,
    private val store: SuggestionStore,
    private val isVoiceAvailable: () -> Boolean = { false },
    private val onStartVoice: (String) -> Boolean = { false },
    private val onStopVoice: () -> Unit = {},
    private val onSpeakText: (String, String) -> Boolean = { _, _ -> false },
    private val onStopSpeaking: () -> Unit = {},
) {
    @JavascriptInterface
    fun isNativeVoiceAvailable(): Boolean = isVoiceAvailable()

    @JavascriptInterface
    fun startVoiceRecognition(localeTag: String?): Boolean =
        onStartVoice(localeTag?.trim().orEmpty().ifEmpty { "en-IN" })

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
        obj.put("version", 2)
        obj.put("hostedOrigin", BuildConfig.HOSTED_WEB_ORIGIN)
        obj.put("notificationAccessGranted", isNotificationAccessGranted(context))
        obj.put("disclosureConsented", store.isDisclosureConsented())
        obj.put("listenerEnabled", store.isListenerEnabled())
        obj.put("selectedSourceIds", JSONArray(store.getSelectedSources().toList()))
        obj.put("pendingCount", store.getPendingCount())
        return obj.toString()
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
