package `in`.paisabachao.app

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/**
 * Private on-device store for NotificationListenerService consent, selected apps,
 * and sanitized pending suggestions scoped strictly to the active profile/guest ID.
 * Default state is strictly OFF with zero selected apps.
 */
class SuggestionStore(context: Context) {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    @Synchronized
    fun isDisclosureConsented(): Boolean = prefs.getBoolean(KEY_DISCLOSURE_CONSENTED, false)

    @Synchronized
    fun setDisclosureConsented(consented: Boolean) {
        prefs.edit().putBoolean(KEY_DISCLOSURE_CONSENTED, consented).apply()
    }

    @Synchronized
    fun isListenerEnabled(): Boolean = prefs.getBoolean(KEY_LISTENER_ENABLED, false)

    @Synchronized
    fun setListenerEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_LISTENER_ENABLED, enabled).apply()
    }

    @Synchronized
    fun getSelectedSources(): Set<String> {
        val saved = prefs.getStringSet(KEY_SELECTED_SOURCES, emptySet()) ?: emptySet()
        return saved.intersect(SupportedPaymentSources.VALID_IDS)
    }

    @Synchronized
    fun setSelectedSources(ids: Set<String>) {
        val sanitized = ids.intersect(SupportedPaymentSources.VALID_IDS)
        prefs.edit().putStringSet(KEY_SELECTED_SOURCES, sanitized).apply()
    }

    @Synchronized
    fun getActiveScopeId(): String = prefs.getString(KEY_ACTIVE_SCOPE_ID, "") ?: ""

    @Synchronized
    fun setActiveScopeId(scopeId: String) {
        val clean = scopeId.trim().take(128)
        prefs.edit().putString(KEY_ACTIVE_SCOPE_ID, clean).apply()
    }

    @Synchronized
    fun isCaptureActive(): Boolean =
        isDisclosureConsented() &&
            isListenerEnabled() &&
            getActiveScopeId().isNotEmpty() &&
            getSelectedSources().isNotEmpty()

    @Synchronized
    fun getPendingCount(scopeId: String = getActiveScopeId()): Int {
        if (scopeId.isEmpty()) return 0
        return loadDraftsLocked(scopeId).size
    }

    @Synchronized
    fun saveIncomingDraft(draft: SanitizedSuggestionDraft) {
        val scopeId = getActiveScopeId()
        if (scopeId.isEmpty()) return
        val current = loadDraftsLocked(scopeId)
        val merged = PaymentNotificationParser.mergeOrFlag(current, emptySet(), draft)
        // Cap queue to 100 sanitized items to keep local storage bounded
        saveDraftsLocked(scopeId, merged.drafts.take(100))
    }

    @Synchronized
    fun drainPendingAsJson(scopeId: String = getActiveScopeId()): String {
        if (scopeId.isEmpty()) return "[]"
        val drafts = loadDraftsLocked(scopeId)
        prefs.edit().remove(pendingKey(scopeId)).apply()
        return serializeDrafts(drafts)
    }

    @Synchronized
    fun clearPending(scopeId: String = getActiveScopeId()) {
        if (scopeId.isNotEmpty()) {
            prefs.edit().remove(pendingKey(scopeId)).apply()
        }
    }

    private fun pendingKey(scopeId: String): String = "$KEY_PENDING_PREFIX$scopeId"

    private fun loadDraftsLocked(scopeId: String): List<SanitizedSuggestionDraft> {
        val raw = prefs.getString(pendingKey(scopeId), null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            val list = ArrayList<SanitizedSuggestionDraft>(arr.length())
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val sourcesArr = obj.optJSONArray("mergedSources")
                val mergedSources = mutableListOf<String>()
                if (sourcesArr != null) {
                    for (j in 0 until sourcesArr.length()) {
                        sourcesArr.optString(j).takeIf { it.isNotBlank() }?.let(mergedSources::add)
                    }
                }
                val refsArr = obj.optJSONArray("mergedRefHashes")
                val mergedRefs = mutableListOf<String>()
                if (refsArr != null) {
                    for (j in 0 until refsArr.length()) {
                        refsArr.optString(j).takeIf { it.isNotBlank() }?.let(mergedRefs::add)
                    }
                }
                list.add(
                    SanitizedSuggestionDraft(
                        id = obj.optString("id"),
                        amount = obj.optDouble("amount", 0.0),
                        merchant = obj.optString("merchant", ""),
                        sourceAppId = obj.optString("sourceAppId"),
                        sourceLabel = obj.optString("sourceLabel"),
                        mergedSources = mergedSources,
                        paymentMethod = obj.optString("paymentMethod", "upi"),
                        category = obj.optString("category", "Other"),
                        occurredAt = obj.optString("occurredAt"),
                        date = obj.optString("date"),
                        refHash = obj.optString("refHash").takeIf { it.isNotBlank() && it != "null" },
                        mergedRefHashes = mergedRefs,
                        possibleDuplicate = obj.optBoolean("possibleDuplicate", false),
                        duplicateGroupId = obj.optString("duplicateGroupId").takeIf { it.isNotBlank() && it != "null" },
                        duplicateReason = obj.optString("duplicateReason").takeIf { it.isNotBlank() && it != "null" },
                    ),
                )
            }
            list
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun saveDraftsLocked(scopeId: String, drafts: List<SanitizedSuggestionDraft>) {
        prefs.edit().putString(pendingKey(scopeId), serializeDrafts(drafts)).apply()
    }

    private fun serializeDrafts(drafts: List<SanitizedSuggestionDraft>): String {
        val arr = JSONArray()
        for (d in drafts) {
            val obj = JSONObject()
            obj.put("id", d.id)
            obj.put("amount", d.amount)
            obj.put("merchant", d.merchant)
            obj.put("sourceAppId", d.sourceAppId)
            obj.put("sourceLabel", d.sourceLabel)
            obj.put("mergedSources", JSONArray(d.mergedSources))
            obj.put("paymentMethod", d.paymentMethod)
            obj.put("category", d.category)
            obj.put("occurredAt", d.occurredAt)
            obj.put("date", d.date)
            obj.put("refHash", d.refHash ?: JSONObject.NULL)
            obj.put("mergedRefHashes", JSONArray(d.mergedRefHashes))
            obj.put("possibleDuplicate", d.possibleDuplicate)
            obj.put("duplicateGroupId", d.duplicateGroupId ?: JSONObject.NULL)
            obj.put("duplicateReason", d.duplicateReason ?: JSONObject.NULL)
            arr.put(obj)
        }
        return arr.toString()
    }

    companion object {
        private const val PREFS_NAME = "paisabachao_payment_listener_prefs"
        private const val KEY_DISCLOSURE_CONSENTED = "disclosure_consented"
        private const val KEY_LISTENER_ENABLED = "listener_enabled"
        private const val KEY_SELECTED_SOURCES = "selected_sources"
        private const val KEY_ACTIVE_SCOPE_ID = "active_scope_id"
        private const val KEY_PENDING_PREFIX = "pending_by_scope:"
    }
}
