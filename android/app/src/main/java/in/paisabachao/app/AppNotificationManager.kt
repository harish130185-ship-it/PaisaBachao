package `in`.paisabachao.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.text.NumberFormat
import java.util.Locale

/**
 * Manages PaisaBachao local Android notifications and background bill reminder alarms.
 * - Zero Firebase / network dependency; all reminders stay strictly on device.
 * - Respects active profile scope (signed-in user ID or 'guest'; paused when signed out).
 * - Uses inexact AlarmManager.setAndAllowWhileIdle (no SCHEDULE_EXACT_ALARM permission needed).
 * - Redacts currency amounts when hideAmounts is enabled.
 */
object AppNotificationManager {
    const val CHANNEL_BILLS = "pb_bill_reminders"
    const val CHANNEL_ALERTS = "pb_app_alerts"
    const val CHANNEL_DRAFTS = "pb_payment_drafts"
    const val EXTRA_TARGET_ROUTE = "in.paisabachao.app.EXTRA_TARGET_ROUTE"

    private const val PREFS_NAME = "paisabachao_device_notifications"
    private const val KEY_ALERTS_ENABLED_PREFIX = "alerts_enabled:"
    private const val KEY_HIDE_AMOUNTS_PREFIX = "hide_amounts:"
    private const val KEY_ACTIVE_SCOPE_ID = "active_scope_id"
    private const val KEY_BILLS_PREFIX = "scheduled_bills:"
    private const val KEY_DELIVERED_PREFIX = "delivered_keys:"
    private const val KEY_POSTED_IDS_PREFIX = "posted_ids:"
    private const val ALARM_REQUEST_CODE = 42001
    private const val MAX_DELIVERED_KEYS = 200
    private const val MAX_SCHEDULED_BILLS = 100
    private const val BRAND_COLOR = 0xFF087F5B.toInt()
    private val lock = Any()

    private fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val app = context.applicationContext
        val nm = app.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return

        val billsChannel = NotificationChannel(
            CHANNEL_BILLS,
            app.getString(R.string.notif_channel_bills_name),
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = app.getString(R.string.notif_channel_bills_desc)
            enableVibration(true)
            lockscreenVisibility = Notification.VISIBILITY_PRIVATE
        }

        val alertsChannel = NotificationChannel(
            CHANNEL_ALERTS,
            app.getString(R.string.notif_channel_alerts_name),
            NotificationManager.IMPORTANCE_DEFAULT,
        ).apply {
            description = app.getString(R.string.notif_channel_alerts_desc)
            lockscreenVisibility = Notification.VISIBILITY_PRIVATE
        }

        val draftsChannel = NotificationChannel(
            CHANNEL_DRAFTS,
            app.getString(R.string.notif_channel_drafts_name),
            NotificationManager.IMPORTANCE_DEFAULT,
        ).apply {
            description = app.getString(R.string.notif_channel_drafts_desc)
            lockscreenVisibility = Notification.VISIBILITY_PRIVATE
        }

        nm.createNotificationChannel(billsChannel)
        nm.createNotificationChannel(alertsChannel)
        nm.createNotificationChannel(draftsChannel)
    }

    fun isRuntimePermissionGranted(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                context.applicationContext,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    fun areSystemNotificationsEnabled(context: Context): Boolean {
        return try {
            NotificationManagerCompat.from(context.applicationContext).areNotificationsEnabled()
        } catch (_: Exception) {
            false
        }
    }

    fun canPostNotifications(context: Context): Boolean =
        isRuntimePermissionGranted(context) && areSystemNotificationsEnabled(context)

    fun isAlertsEnabled(context: Context): Boolean = synchronized(lock) {
        val sp = prefs(context)
        val activeScope = sp.getString(KEY_ACTIVE_SCOPE_ID, "") ?: ""
        if (activeScope.isEmpty()) return@synchronized false
        sp.getBoolean("$KEY_ALERTS_ENABLED_PREFIX$activeScope", true)
    }

    fun isHideAmounts(context: Context): Boolean = synchronized(lock) {
        val sp = prefs(context)
        val activeScope = sp.getString(KEY_ACTIVE_SCOPE_ID, "") ?: ""
        if (activeScope.isEmpty()) return@synchronized true
        sp.getBoolean("$KEY_HIDE_AMOUNTS_PREFIX$activeScope", false)
    }

    fun getActiveScopeId(context: Context): String =
        synchronized(lock) { prefs(context).getString(KEY_ACTIVE_SCOPE_ID, "") ?: "" }

    fun getStatusJson(context: Context): String {
        val obj = JSONObject()
        obj.put("supported", true)
        obj.put("permissionGranted", isRuntimePermissionGranted(context))
        obj.put("systemNotificationsEnabled", areSystemNotificationsEnabled(context))
        obj.put("alertsEnabled", isAlertsEnabled(context))
        obj.put("sdkInt", Build.VERSION.SDK_INT)
        return obj.toString()
    }

    fun updateConfig(context: Context, scopeId: String, alertsEnabled: Boolean, hideAmounts: Boolean) {
        val app = context.applicationContext
        val cleanScope = scopeId.trim().take(128)
        val previousScope: String
        val stalePostedIds: List<Int>
        synchronized(lock) {
            val sp = prefs(app)
            previousScope = sp.getString(KEY_ACTIVE_SCOPE_ID, "") ?: ""
            stalePostedIds = if (previousScope.isNotEmpty() && previousScope != cleanScope) {
                loadPostedIdsLocked(app, previousScope)
            } else {
                emptyList()
            }
            val editor = sp.edit()
                .putString(KEY_ACTIVE_SCOPE_ID, cleanScope)
            if (cleanScope.isNotEmpty()) {
                editor.putBoolean("$KEY_ALERTS_ENABLED_PREFIX$cleanScope", alertsEnabled)
                editor.putBoolean("$KEY_HIDE_AMOUNTS_PREFIX$cleanScope", hideAmounts)
            }
            if (previousScope.isNotEmpty() && previousScope != cleanScope) {
                editor.remove("$KEY_POSTED_IDS_PREFIX$previousScope")
            }
            editor.commit()
        }
        if (stalePostedIds.isNotEmpty()) {
            val nm = NotificationManagerCompat.from(app)
            for (id in stalePostedIds) {
                try {
                    nm.cancel(id)
                } catch (_: Exception) {
                    // ignore cancel failure
                }
            }
        }
        if (cleanScope.isEmpty() || !alertsEnabled || !canPostNotifications(app)) {
            cancelBillAlarm(app)
        } else {
            scheduleNextBillAlarm(app)
        }
    }

    fun resolveChannelId(channelKey: String?): String = when (channelKey?.trim()?.lowercase(Locale.ROOT)) {
        "bill", "bills", CHANNEL_BILLS -> CHANNEL_BILLS
        "draft", "drafts", "payment", CHANNEL_DRAFTS -> CHANNEL_DRAFTS
        else -> CHANNEL_ALERTS
    }

    /**
     * Posts a local notification if permitted, enabled, matching active scope, and not yet delivered.
     * When dedupeKey is blank or isTest is true, skips dedupe gating (used for manual Test button).
     */
    @SuppressLint("MissingPermission")
    fun showNotificationIfAllowed(
        context: Context,
        scopeId: String,
        dedupeKey: String,
        channelKey: String?,
        title: String,
        body: String,
        route: String?,
        isTest: Boolean = false,
        stableIdKey: String? = null,
    ): Boolean {
        val app = context.applicationContext
        val cleanScope = scopeId.trim().take(128)
        val cleanTitle = title.trim().take(120)
        val cleanBody = body.trim().take(280)
        if (cleanScope.isEmpty() || cleanTitle.isEmpty()) return false
        if (!canPostNotifications(app)) return false
        if (!isTest && !isAlertsEnabled(app)) return false

        val cleanDedupe = dedupeKey.trim().take(160)
        val canPost = canPostNotifications(app)
        val alertsEnabled = isAlertsEnabled(app)
        synchronized(lock) {
            val activeScope = prefs(app).getString(KEY_ACTIVE_SCOPE_ID, "") ?: ""
            val delivered = if (cleanScope.isNotEmpty()) loadDeliveredKeysLocked(app, cleanScope) else emptySet()
            if (!BillReminderScheduler.shouldDeliverNotification(
                    activeScopeId = activeScope,
                    requestedScopeId = cleanScope,
                    alertsEnabled = alertsEnabled,
                    canPost = canPost,
                    isTest = isTest,
                    dedupeKey = cleanDedupe,
                    deliveredKeys = delivered,
                )
            ) {
                return false
            }
        }

        ensureChannels(app)
        val channelId = resolveChannelId(channelKey)
        val safeRoute = BillReminderScheduler.sanitizeAppRoute(route)
        val notifKey = stableIdKey?.takeIf { it.isNotBlank() }
            ?: cleanDedupe.takeIf { it.isNotBlank() }
            ?: "$channelId:$cleanTitle"
        val notifId = notifIdFor(notifKey)

        val launchIntent = Intent(app, MainActivity::class.java).apply {
            action = Intent.ACTION_VIEW
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            putExtra(EXTRA_TARGET_ROUTE, safeRoute)
        }
        val contentIntent = PendingIntent.getActivity(
            app,
            notifId,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val priority = if (channelId == CHANNEL_BILLS) {
            NotificationCompat.PRIORITY_HIGH
        } else {
            NotificationCompat.PRIORITY_DEFAULT
        }
        val category = if (channelId == CHANNEL_BILLS) {
            NotificationCompat.CATEGORY_REMINDER
        } else {
            NotificationCompat.CATEGORY_STATUS
        }
        val hideAmounts = isHideAmounts(app)
        val effectiveBody = if (hideAmounts && !isTest) {
            BillReminderScheduler.redactFinancialDetail(cleanBody)
        } else {
            cleanBody
        }
        val publicText = BillReminderScheduler.publicLockscreenText(channelId)
        val publicNotification = NotificationCompat.Builder(app, channelId)
            .setSmallIcon(R.drawable.ic_stat_notification)
            .setColor(BRAND_COLOR)
            .setContentTitle(publicText.title)
            .setContentText(publicText.body)
            .setPriority(priority)
            .setCategory(category)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build()

        // Always protect financial notification content on the lock screen by default.
        val notification = NotificationCompat.Builder(app, channelId)
            .setSmallIcon(R.drawable.ic_stat_notification)
            .setColor(BRAND_COLOR)
            .setContentTitle(cleanTitle)
            .setContentText(effectiveBody)
            .setStyle(NotificationCompat.BigTextStyle().bigText(effectiveBody))
            .setAutoCancel(true)
            .setPriority(priority)
            .setCategory(category)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(publicNotification)
            .setContentIntent(contentIntent)
            .build()

        return try {
            NotificationManagerCompat.from(app).notify(notifId, notification)
            synchronized(lock) {
                if (!isTest && cleanDedupe.isNotEmpty()) {
                    recordDeliveredKeyLocked(app, cleanScope, cleanDedupe)
                }
                recordPostedIdLocked(app, cleanScope, notifId)
            }
            true
        } catch (_: SecurityException) {
            false
        } catch (_: Exception) {
            false
        }
    }

    /**
     * Syncs unpaid bill reminders from the WebView and schedules the next background alarm.
     * Cancels notifications for any previously scheduled bill that was marked paid or deleted.
     */
    fun syncScheduledBills(context: Context, scopeId: String, billsJson: String): Boolean {
        val app = context.applicationContext
        val cleanScope = scopeId.trim().take(128)
        if (cleanScope.isEmpty()) return false

        val parsedBills = parseScheduledBills(billsJson)
        val removedIds: List<String>
        synchronized(lock) {
            val activeScope = prefs(app).getString(KEY_ACTIVE_SCOPE_ID, "") ?: ""
            if (activeScope.isEmpty() || activeScope != cleanScope) return false

            val previousIds = loadScheduledBillsLocked(app, cleanScope).map { it.id }.toSet()
            val nextIds = parsedBills.map { it.id }.toSet()
            removedIds = (previousIds - nextIds).toList()

            prefs(app).edit()
                .putString("$KEY_BILLS_PREFIX$cleanScope", serializeBills(parsedBills))
                .commit()
        }

        val nm = NotificationManagerCompat.from(app)
        for (billId in removedIds) {
            try {
                nm.cancel(notifIdFor("bill:$billId"))
            } catch (_: Exception) {
                // ignore cancel failure
            }
        }

        scheduleNextBillAlarm(app)
        return true
    }

    /**
     * Triggered by BillReminderReceiver / BillReminderBootReceiver while app may be closed.
     */
    fun runBillReminderCheck(context: Context, nowMs: Long = System.currentTimeMillis()) {
        val app = context.applicationContext
        if (!canPostNotifications(app) || !isAlertsEnabled(app)) {
            cancelBillAlarm(app)
            return
        }

        val scopeId: String
        val bills: List<ScheduledBillItem>
        val delivered: Set<String>
        synchronized(lock) {
            scopeId = prefs(app).getString(KEY_ACTIVE_SCOPE_ID, "") ?: ""
            if (scopeId.isEmpty()) return
            bills = loadScheduledBillsLocked(app, scopeId)
            delivered = loadDeliveredKeysLocked(app, scopeId)
        }

        val dueAlerts = BillReminderScheduler.findDueAlerts(
            bills = bills,
            nowMs = nowMs,
            deliveredKeys = delivered,
            hideAmounts = isHideAmounts(app),
        )
        for (alert in dueAlerts) {
            showNotificationIfAllowed(
                context = app,
                scopeId = scopeId,
                dedupeKey = alert.dedupeKey,
                channelKey = CHANNEL_BILLS,
                title = alert.title,
                body = alert.body,
                route = "/app/bills",
                isTest = false,
                stableIdKey = "bill:${alert.bill.id}",
            )
        }

        scheduleNextBillAlarm(app, nowMs)
    }

    fun scheduleNextBillAlarm(context: Context, nowMs: Long = System.currentTimeMillis()) {
        val app = context.applicationContext
        if (!canPostNotifications(app) || !isAlertsEnabled(app)) {
            cancelBillAlarm(app)
            return
        }

        val bills: List<ScheduledBillItem>
        val delivered: Set<String>
        synchronized(lock) {
            val scopeId = prefs(app).getString(KEY_ACTIVE_SCOPE_ID, "") ?: ""
            if (scopeId.isEmpty()) {
                cancelBillAlarm(app)
                return
            }
            bills = loadScheduledBillsLocked(app, scopeId)
            delivered = loadDeliveredKeysLocked(app, scopeId)
        }

        val nextMs = BillReminderScheduler.computeNextAlarmTimeMs(
            bills = bills,
            nowMs = nowMs,
            deliveredKeys = delivered,
            allowTodayCatchUp = false,
        )
        if (nextMs == null) {
            cancelBillAlarm(app)
            return
        }

        val alarmManager = app.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val pendingIntent = buildAlarmPendingIntent(app)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nextMs, pendingIntent)
            } else {
                alarmManager.set(AlarmManager.RTC_WAKEUP, nextMs, pendingIntent)
            }
        } catch (_: Exception) {
            // ignore scheduling errors on restricted OEM devices
        }
    }

    fun cancelBillAlarm(context: Context) {
        val app = context.applicationContext
        val alarmManager = app.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        try {
            alarmManager.cancel(buildAlarmPendingIntent(app))
        } catch (_: Exception) {
            // ignore
        }
    }

    /**
     * Called by PaymentNotificationListenerService ONLY after a sanitized draft is saved locally.
     * Never exposes raw text, OTPs, account/card numbers, or full UPI IDs.
     */
    fun notifyPaymentDraftDetected(context: Context, scopeId: String, draft: SanitizedSuggestionDraft) {
        val app = context.applicationContext
        val hideAmounts = isHideAmounts(app)
        val source = draft.sourceLabel.ifBlank { "Payment app" }.take(40)
        val merchant = draft.merchant.trim().take(40)
        val title = "New payment draft detected"
        val body = if (hideAmounts) {
            if (merchant.isNotEmpty()) {
                "$source • $merchant — tap to review."
            } else {
                "$source alert ready — tap to review."
            }
        } else {
            val formatted = try {
                val nf = NumberFormat.getCurrencyInstance(Locale.forLanguageTag("en-IN"))
                nf.format(draft.amount)
            } catch (_: Exception) {
                String.format(Locale.US, "Rs %.2f", draft.amount)
            }
            if (merchant.isNotEmpty()) {
                "$formatted at $merchant ($source) — tap to review."
            } else {
                "$formatted ($source) — tap to review."
            }
        }

        showNotificationIfAllowed(
            context = app,
            scopeId = scopeId,
            dedupeKey = "draft:${draft.id}",
            channelKey = CHANNEL_DRAFTS,
            title = title,
            body = body,
            route = "/app/expenses?tab=review",
            isTest = false,
            stableIdKey = "draft:${draft.id}",
        )
    }

    fun clearScopeNotifications(context: Context, scopeId: String) {
        val app = context.applicationContext
        val cleanScope = scopeId.trim().take(128)
        val postedIds: List<Int>
        synchronized(lock) {
            postedIds = if (cleanScope.isNotEmpty()) loadPostedIdsLocked(app, cleanScope) else emptyList()
            val editor = prefs(app).edit()
            if (cleanScope.isNotEmpty()) {
                editor.remove("$KEY_BILLS_PREFIX$cleanScope")
                editor.remove("$KEY_DELIVERED_PREFIX$cleanScope")
                editor.remove("$KEY_POSTED_IDS_PREFIX$cleanScope")
                editor.remove("$KEY_ALERTS_ENABLED_PREFIX$cleanScope")
                editor.remove("$KEY_HIDE_AMOUNTS_PREFIX$cleanScope")
            }
            val active = prefs(app).getString(KEY_ACTIVE_SCOPE_ID, "") ?: ""
            if (cleanScope.isEmpty() || active == cleanScope) {
                editor.putString(KEY_ACTIVE_SCOPE_ID, "")
            }
            editor.commit()
        }

        val nm = NotificationManagerCompat.from(app)
        for (id in postedIds) {
            try {
                nm.cancel(id)
            } catch (_: Exception) {
                // ignore
            }
        }
        cancelBillAlarm(app)
    }

    private fun buildAlarmPendingIntent(context: Context): PendingIntent {
        val intent = Intent(context, BillReminderReceiver::class.java).apply {
            action = BillReminderReceiver.ACTION_CHECK_BILLS
        }
        return PendingIntent.getBroadcast(
            context,
            ALARM_REQUEST_CODE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun notifIdFor(key: String): Int = (key.hashCode() and 0x7FFFFFFF).coerceAtLeast(1)

    private fun parseScheduledBills(rawJson: String): List<ScheduledBillItem> {
        return try {
            val arr = JSONArray(rawJson)
            val list = ArrayList<ScheduledBillItem>(minOf(arr.length(), MAX_SCHEDULED_BILLS))
            for (i in 0 until arr.length()) {
                if (list.size >= MAX_SCHEDULED_BILLS) break
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.optString("id").trim().take(80)
                val title = obj.optString("title").trim().take(80)
                val dueDate = obj.optString("dueDate").trim()
                if (id.isEmpty() || title.isEmpty() || !BillReminderScheduler.isValidIsoDate(dueDate)) continue
                list.add(
                    ScheduledBillItem(
                        id = id,
                        title = title,
                        detail = obj.optString("detail").trim().take(200),
                        dueDate = dueDate,
                        reminderDaysBefore = obj.optInt("reminderDaysBefore", 3).coerceIn(0, 30),
                        timezone = obj.optString("timezone").trim().ifEmpty { "Asia/Kolkata" }.take(64),
                    ),
                )
            }
            list
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun serializeBills(bills: List<ScheduledBillItem>): String {
        val arr = JSONArray()
        for (bill in bills) {
            val obj = JSONObject()
            obj.put("id", bill.id)
            obj.put("title", bill.title)
            obj.put("detail", bill.detail)
            obj.put("dueDate", bill.dueDate)
            obj.put("reminderDaysBefore", bill.reminderDaysBefore)
            obj.put("timezone", bill.timezone)
            arr.put(obj)
        }
        return arr.toString()
    }

    private fun loadScheduledBillsLocked(context: Context, scopeId: String): List<ScheduledBillItem> {
        val raw = prefs(context).getString("$KEY_BILLS_PREFIX$scopeId", null) ?: return emptyList()
        return parseScheduledBills(raw)
    }

    private fun loadDeliveredKeysLocked(context: Context, scopeId: String): Set<String> {
        val raw = prefs(context).getString("$KEY_DELIVERED_PREFIX$scopeId", null) ?: return emptySet()
        return try {
            val arr = JSONArray(raw)
            val set = LinkedHashSet<String>(arr.length())
            for (i in 0 until arr.length()) {
                arr.optString(i).takeIf { it.isNotBlank() }?.let(set::add)
            }
            set
        } catch (_: Exception) {
            emptySet()
        }
    }

    private fun recordDeliveredKeyLocked(context: Context, scopeId: String, key: String) {
        val current = loadDeliveredKeysLocked(context, scopeId).toMutableList()
        current.remove(key)
        current.add(key)
        val trimmed = if (current.size > MAX_DELIVERED_KEYS) {
            current.takeLast(MAX_DELIVERED_KEYS)
        } else {
            current
        }
        val arr = JSONArray()
        for (k in trimmed) arr.put(k)
        prefs(context).edit().putString("$KEY_DELIVERED_PREFIX$scopeId", arr.toString()).commit()
    }

    private fun loadPostedIdsLocked(context: Context, scopeId: String): List<Int> {
        val raw = prefs(context).getString("$KEY_POSTED_IDS_PREFIX$scopeId", null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            val list = ArrayList<Int>(arr.length())
            for (i in 0 until arr.length()) {
                val id = arr.optInt(i, 0)
                if (id > 0) list.add(id)
            }
            list
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun recordPostedIdLocked(context: Context, scopeId: String, notifId: Int) {
        val current = loadPostedIdsLocked(context, scopeId).toMutableList()
        current.remove(notifId)
        current.add(notifId)
        val trimmed = if (current.size > MAX_DELIVERED_KEYS) {
            current.takeLast(MAX_DELIVERED_KEYS)
        } else {
            current
        }
        val arr = JSONArray()
        for (id in trimmed) arr.put(id)
        prefs(context).edit().putString("$KEY_POSTED_IDS_PREFIX$scopeId", arr.toString()).commit()
    }
}
