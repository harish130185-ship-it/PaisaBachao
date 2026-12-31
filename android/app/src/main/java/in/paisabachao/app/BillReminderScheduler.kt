package `in`.paisabachao.app

import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

data class ScheduledBillItem(
    val id: String,
    val title: String,
    val detail: String,
    val dueDate: String,
    val reminderDaysBefore: Int,
    val timezone: String,
)

data class DueBillAlert(
    val bill: ScheduledBillItem,
    val dedupeKey: String,
    val title: String,
    val body: String,
    val diffDays: Int,
)

data class PublicNotificationText(
    val title: String,
    val body: String,
)

/**
 * Pure Kotlin bill reminder scheduling and validation helpers (API 24+ safe, zero java.time dependency).
 */
object BillReminderScheduler {
    const val REMINDER_HOUR_LOCAL = 9
    const val REMINDER_MINUTE_LOCAL = 0
    private const val MIN_OVERDUE_DIFF_DAYS = -2
    private const val MILLIS_PER_DAY = 86_400_000L
    private val ISO_DATE_REGEX = Regex("""^(\d{4})-(\d{2})-(\d{2})$""")
    private val CURRENCY_PATTERN = Regex("""(?:₹|\$|€|£|Rs\.?|INR)\s*[\d,]+(?:\.\d+)?|\d[\d,]*\.\d{2}""", RegexOption.IGNORE_CASE)

    /**
     * Generic non-financial text shown on the lock screen (VISIBILITY_PRIVATE public version).
     * Never includes amounts, merchant names, account details, or bill titles.
     */
    fun publicLockscreenText(channelId: String): PublicNotificationText = when (channelId) {
        "pb_bill_reminders" -> PublicNotificationText(
            title = "PaisaBachao",
            body = "You have a bill reminder. Unlock to view details.",
        )
        "pb_payment_drafts" -> PublicNotificationText(
            title = "PaisaBachao",
            body = "New payment draft ready to review. Unlock to open.",
        )
        else -> PublicNotificationText(
            title = "PaisaBachao",
            body = "You have a new alert. Unlock to view details.",
        )
    }

    /**
     * Defense-in-depth redaction used when Hide Amounts is enabled so even stale queued text
     * cannot display currency amounts in a notification shade.
     */
    fun redactFinancialDetail(detail: String): String {
        val clean = detail.trim()
        if (clean.isEmpty()) return "Tap to review in PaisaBachao."
        if (!CURRENCY_PATTERN.containsMatchIn(clean) && !clean.contains('%')) {
            return clean
        }
        val dateMatch = Regex("""\b\d{4}-\d{2}-\d{2}\b""").find(clean)?.value
        return if (dateMatch != null) {
            "Due $dateMatch — tap to review."
        } else {
            "Tap to review in PaisaBachao."
        }
    }

    /**
     * Centralized gating check for local notifications across pause, sign-out, account switch,
     * device-local OS permission state, and per-day deduplication.
     */
    fun shouldDeliverNotification(
        activeScopeId: String,
        requestedScopeId: String,
        alertsEnabled: Boolean,
        canPost: Boolean,
        isTest: Boolean,
        dedupeKey: String,
        deliveredKeys: Set<String>,
    ): Boolean {
        val active = activeScopeId.trim()
        val requested = requestedScopeId.trim()
        if (requested.isEmpty() || active.isEmpty() || active != requested) return false
        if (!canPost) return false
        if (!isTest && !alertsEnabled) return false
        val cleanDedupe = dedupeKey.trim()
        if (!isTest && cleanDedupe.isNotEmpty() && cleanDedupe in deliveredKeys) return false
        return true
    }

    fun sanitizeAppRoute(raw: String?): String {
        val clean = raw?.trim().orEmpty()
        if (!clean.startsWith("/app")) return "/app"
        if (clean.startsWith("//") || clean.contains("://") || clean.contains('\r') || clean.contains('\n')) {
            return "/app"
        }
        return clean
    }

    fun isValidIsoDate(raw: String?): Boolean {
        val match = ISO_DATE_REGEX.matchEntire(raw?.trim().orEmpty()) ?: return false
        val year = match.groupValues[1].toIntOrNull() ?: return false
        val month = match.groupValues[2].toIntOrNull() ?: return false
        val day = match.groupValues[3].toIntOrNull() ?: return false
        if (month !in 1..12 || day !in 1..31) return false
        val cal = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
            isLenient = false
            clear()
            set(year, month - 1, day, 12, 0, 0)
        }
        return try {
            cal.get(Calendar.YEAR) == year &&
                cal.get(Calendar.MONTH) == month - 1 &&
                cal.get(Calendar.DAY_OF_MONTH) == day
        } catch (_: Exception) {
            false
        }
    }

    fun resolveTimeZone(tzId: String?): TimeZone {
        val clean = tzId?.trim().orEmpty()
        if (clean.isEmpty()) return TimeZone.getDefault()
        val tz = TimeZone.getTimeZone(clean)
        return if (tz.id == "GMT" && !clean.equals("GMT", ignoreCase = true) && !clean.equals("UTC", ignoreCase = true)) {
            TimeZone.getDefault()
        } else {
            tz
        }
    }

    fun todayIsoInZone(nowMs: Long, tz: TimeZone): String {
        val cal = Calendar.getInstance(tz).apply {
            timeInMillis = nowMs
        }
        return String.format(
            Locale.US,
            "%04d-%02d-%02d",
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1,
            cal.get(Calendar.DAY_OF_MONTH),
        )
    }

    fun diffCalendarDays(targetIso: String, todayIso: String): Int? {
        val targetMs = isoDateMiddayUtcMs(targetIso) ?: return null
        val todayMs = isoDateMiddayUtcMs(todayIso) ?: return null
        return ((targetMs - todayMs) / MILLIS_PER_DAY).toInt()
    }

    fun addDaysToIso(baseIso: String, offsetDays: Int): String? {
        val baseMs = isoDateMiddayUtcMs(baseIso) ?: return null
        val cal = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
            timeInMillis = baseMs + offsetDays * MILLIS_PER_DAY
        }
        return String.format(
            Locale.US,
            "%04d-%02d-%02d",
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1,
            cal.get(Calendar.DAY_OF_MONTH),
        )
    }

    fun localMorningEpochMs(isoDate: String, tz: TimeZone, hour: Int = REMINDER_HOUR_LOCAL, minute: Int = REMINDER_MINUTE_LOCAL): Long? {
        val match = ISO_DATE_REGEX.matchEntire(isoDate.trim()) ?: return null
        if (!isValidIsoDate(isoDate)) return null
        val year = match.groupValues[1].toIntOrNull() ?: return null
        val month = match.groupValues[2].toIntOrNull() ?: return null
        val day = match.groupValues[3].toIntOrNull() ?: return null
        val cal = Calendar.getInstance(tz).apply {
            clear()
            set(year, month - 1, day, hour, minute, 0)
            set(Calendar.MILLISECOND, 0)
        }
        return cal.timeInMillis
    }

    fun findDueAlerts(
        bills: List<ScheduledBillItem>,
        nowMs: Long,
        deliveredKeys: Set<String>,
        hideAmounts: Boolean = false,
    ): List<DueBillAlert> {
        val out = mutableListOf<DueBillAlert>()
        for (bill in bills) {
            if (bill.id.isBlank() || bill.title.isBlank() || !isValidIsoDate(bill.dueDate)) continue
            val tz = resolveTimeZone(bill.timezone)
            val todayIso = todayIsoInZone(nowMs, tz)
            val diffDays = diffCalendarDays(bill.dueDate, todayIso) ?: continue
            val daysBefore = bill.reminderDaysBefore.coerceIn(0, 30)
            if (diffDays !in MIN_OVERDUE_DIFF_DAYS..daysBefore) continue

            val dedupeKey = "bill:${bill.id}:$todayIso"
            if (dedupeKey in deliveredKeys) continue

            val prefix = if (diffDays < 0) "Bill overdue" else "Bill due"
            val whenLabel = when {
                diffDays < 0 -> "Overdue (${bill.dueDate})"
                diffDays == 0 -> "Due today (${bill.dueDate})"
                diffDays == 1 -> "Due tomorrow (${bill.dueDate})"
                else -> "Due ${bill.dueDate}"
            }
            val body = if (hideAmounts) {
                "$whenLabel — tap to review."
            } else if (bill.detail.isNotBlank()) {
                val tail = bill.detail.substringAfter("•", "").trim()
                when {
                    tail.isNotEmpty() -> "$whenLabel • $tail"
                    bill.detail.contains("tap to review", ignoreCase = true) -> "$whenLabel — tap to review."
                    else -> bill.detail
                }
            } else {
                whenLabel
            }

            out.add(
                DueBillAlert(
                    bill = bill,
                    dedupeKey = dedupeKey,
                    title = "$prefix: ${bill.title}",
                    body = body,
                    diffDays = diffDays,
                ),
            )
        }
        return out
    }

    /**
     * Computes the next morning alarm epoch timestamp across all unpaid bills.
     * Skips dates whose alert key has already been delivered so we never loop on the same day.
     */
    fun computeNextAlarmTimeMs(
        bills: List<ScheduledBillItem>,
        nowMs: Long,
        deliveredKeys: Set<String>,
        allowTodayCatchUp: Boolean = false,
    ): Long? {
        var earliest: Long? = null
        val minTriggerMs = nowMs + 60_000L

        for (bill in bills) {
            if (bill.id.isBlank() || bill.title.isBlank() || !isValidIsoDate(bill.dueDate)) continue
            val tz = resolveTimeZone(bill.timezone)
            val daysBefore = bill.reminderDaysBefore.coerceIn(0, 30)
            val todayIso = todayIsoInZone(nowMs, tz)
            val startIso = addDaysToIso(bill.dueDate, -daysBefore) ?: continue
            val endIso = addDaysToIso(bill.dueDate, -MIN_OVERDUE_DIFF_DAYS) ?: continue
            val diffTodayToEnd = diffCalendarDays(endIso, todayIso) ?: continue
            if (diffTodayToEnd < 0) continue

            // Start from max(startIso, todayIso) and walk through endIso (at most 33 days)
            val startOffsetFromToday = diffCalendarDays(startIso, todayIso) ?: continue
            val firstDayOffset = maxOf(0, startOffsetFromToday)
            for (dayOffset in firstDayOffset..diffTodayToEnd) {
                val candidateDate = addDaysToIso(todayIso, dayOffset) ?: continue
                val key = "bill:${bill.id}:$candidateDate"
                if (key in deliveredKeys) continue

                val morningMs = localMorningEpochMs(candidateDate, tz) ?: continue
                if (morningMs >= minTriggerMs) {
                    if (earliest == null || morningMs < earliest) {
                        earliest = morningMs
                    }
                    break
                } else if (dayOffset == 0 && allowTodayCatchUp) {
                    val catchUpMs = nowMs + 2 * 60_000L
                    if (earliest == null || catchUpMs < earliest) {
                        earliest = catchUpMs
                    }
                    break
                }
            }
        }
        return earliest
    }

    private fun isoDateMiddayUtcMs(isoDate: String): Long? {
        val match = ISO_DATE_REGEX.matchEntire(isoDate.trim()) ?: return null
        if (!isValidIsoDate(isoDate)) return null
        val year = match.groupValues[1].toIntOrNull() ?: return null
        val month = match.groupValues[2].toIntOrNull() ?: return null
        val day = match.groupValues[3].toIntOrNull() ?: return null
        val cal = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
            clear()
            set(year, month - 1, day, 12, 0, 0)
            set(Calendar.MILLISECOND, 0)
        }
        return cal.timeInMillis
    }
}
