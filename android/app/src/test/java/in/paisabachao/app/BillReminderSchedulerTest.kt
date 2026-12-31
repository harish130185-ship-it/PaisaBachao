package `in`.paisabachao.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.TimeZone

class BillReminderSchedulerTest {
    private val ist = TimeZone.getTimeZone("Asia/Kolkata")

    @Test
    fun sanitizeAppRoute_allowsOnlyInternalAppRoutes() {
        assertEquals("/app/bills", BillReminderScheduler.sanitizeAppRoute("/app/bills"))
        assertEquals(
            "/app/expenses?tab=review",
            BillReminderScheduler.sanitizeAppRoute("/app/expenses?tab=review"),
        )
        assertEquals("/app", BillReminderScheduler.sanitizeAppRoute("https://evil.example/app"))
        assertEquals("/app", BillReminderScheduler.sanitizeAppRoute("//evil.example/app"))
        assertEquals("/app", BillReminderScheduler.sanitizeAppRoute("/login"))
        assertEquals("/app", BillReminderScheduler.sanitizeAppRoute(null))
    }

    @Test
    fun isValidIsoDate_validatesCalendarBounds() {
        assertTrue(BillReminderScheduler.isValidIsoDate("2026-12-30"))
        assertFalse(BillReminderScheduler.isValidIsoDate("2026-02-30"))
        assertFalse(BillReminderScheduler.isValidIsoDate("2026-13-01"))
        assertFalse(BillReminderScheduler.isValidIsoDate("not-a-date"))
    }

    @Test
    fun findDueAlerts_matchesWindowAndDeduplicates() {
        val bills = listOf(
            ScheduledBillItem(
                id = "b1",
                title = "BESCOM Bill",
                detail = "Due 2026-12-30 • ₹1,250.00",
                dueDate = "2026-12-30",
                reminderDaysBefore = 3,
                timezone = "Asia/Kolkata",
            ),
            ScheduledBillItem(
                id = "b2",
                title = "Future Rent",
                detail = "Due 2027-01-15 • ₹12,000.00",
                dueDate = "2027-01-15",
                reminderDaysBefore = 3,
                timezone = "Asia/Kolkata",
            ),
        )
        val morningMs = BillReminderScheduler.localMorningEpochMs("2026-12-30", ist, 9, 5)!!

        val due = BillReminderScheduler.findDueAlerts(bills, morningMs, emptySet())
        assertEquals(1, due.size)
        assertEquals("Bill due: BESCOM Bill", due[0].title)
        assertEquals("bill:b1:2026-12-30", due[0].dedupeKey)
        assertTrue(due[0].body.contains("Due today (2026-12-30)"))

        val deduped = BillReminderScheduler.findDueAlerts(bills, morningMs, setOf("bill:b1:2026-12-30"))
        assertTrue(deduped.isEmpty())

        val overdueMs = BillReminderScheduler.localMorningEpochMs("2027-01-01", ist, 9, 5)!!
        val overdue = BillReminderScheduler.findDueAlerts(bills, overdueMs, emptySet())
        assertEquals(1, overdue.size)
        assertEquals("Bill overdue: BESCOM Bill", overdue[0].title)

        val tooOldMs = BillReminderScheduler.localMorningEpochMs("2027-01-02", ist, 9, 5)!!
        val tooOld = BillReminderScheduler.findDueAlerts(bills, tooOldMs, emptySet())
        assertTrue(tooOld.isEmpty())
    }

    @Test
    fun computeNextAlarmTimeMs_skipsDeliveredTodayAndReturnsTomorrowMorning() {
        val bills = listOf(
            ScheduledBillItem(
                id = "b1",
                title = "Electricity",
                detail = "Due 2026-12-30 • ₹900.00",
                dueDate = "2026-12-30",
                reminderDaysBefore = 2,
                timezone = "Asia/Kolkata",
            ),
        )
        val beforeMorningMs = BillReminderScheduler.localMorningEpochMs("2026-12-30", ist, 7, 0)!!
        val expectedToday = BillReminderScheduler.localMorningEpochMs("2026-12-30", ist, 9, 0)!!
        assertEquals(
            expectedToday,
            BillReminderScheduler.computeNextAlarmTimeMs(bills, beforeMorningMs, emptySet()),
        )

        val afterMorningMs = BillReminderScheduler.localMorningEpochMs("2026-12-30", ist, 11, 0)!!
        val expectedTomorrow = BillReminderScheduler.localMorningEpochMs("2026-12-31", ist, 9, 0)!!
        assertEquals(
            expectedTomorrow,
            BillReminderScheduler.computeNextAlarmTimeMs(
                bills = bills,
                nowMs = afterMorningMs,
                deliveredKeys = setOf("bill:b1:2026-12-30"),
                allowTodayCatchUp = false,
            ),
        )

        // Past overdue window returns null so alarm is cancelled
        val pastEndMs = BillReminderScheduler.localMorningEpochMs("2027-01-02", ist, 10, 0)!!
        assertNull(BillReminderScheduler.computeNextAlarmTimeMs(bills, pastEndMs, emptySet()))
    }

    @Test
    fun computeNextAlarmTimeMs_noLoopWhenTodayAlreadyPassedAndCatchUpDisabled() {
        val bills = listOf(
            ScheduledBillItem(
                id = "b1",
                title = "EMI",
                detail = "Due 2026-12-30",
                dueDate = "2026-12-30",
                reminderDaysBefore = 0,
                timezone = "Asia/Kolkata",
            ),
        )
        val eveningMs = BillReminderScheduler.localMorningEpochMs("2026-12-30", ist, 18, 0)!!
        val next = BillReminderScheduler.computeNextAlarmTimeMs(
            bills = bills,
            nowMs = eveningMs,
            deliveredKeys = emptySet(),
            allowTodayCatchUp = false,
        )
        assertNotNull(next)
        val expectedTomorrow = BillReminderScheduler.localMorningEpochMs("2026-12-31", ist, 9, 0)!!
        assertEquals(expectedTomorrow, next)
    }

    @Test
    fun publicLockscreenText_isGenericWithoutFinancialDetails() {
        val billPublic = BillReminderScheduler.publicLockscreenText("pb_bill_reminders")
        val draftPublic = BillReminderScheduler.publicLockscreenText("pb_payment_drafts")
        val alertPublic = BillReminderScheduler.publicLockscreenText("pb_app_alerts")

        listOf(billPublic, draftPublic, alertPublic).forEach { pub ->
            assertEquals("PaisaBachao", pub.title)
            assertFalse(pub.body.contains("₹"))
            assertFalse(pub.body.contains("Rs", ignoreCase = true))
            assertFalse(pub.body.contains(Regex("""\d""")))
        }
        assertTrue(billPublic.body.contains("Unlock", ignoreCase = true))
        assertTrue(draftPublic.body.contains("Unlock", ignoreCase = true))
        assertTrue(alertPublic.body.contains("Unlock", ignoreCase = true))
    }

    @Test
    fun findDueAlerts_and_redactFinancialDetail_respectHideAmounts() {
        val bills = listOf(
            ScheduledBillItem(
                id = "b1",
                title = "BESCOM Bill",
                detail = "Due 2026-12-30 • ₹1,250.00",
                dueDate = "2026-12-30",
                reminderDaysBefore = 3,
                timezone = "Asia/Kolkata",
            ),
        )
        val morningMs = BillReminderScheduler.localMorningEpochMs("2026-12-30", ist, 9, 5)!!
        val hidden = BillReminderScheduler.findDueAlerts(bills, morningMs, emptySet(), hideAmounts = true)
        assertEquals(1, hidden.size)
        assertFalse(hidden[0].body.contains("1,250"))
        assertFalse(hidden[0].body.contains("₹"))
        assertTrue(hidden[0].body.contains("Due today (2026-12-30)"))

        assertEquals(
            "Due 2026-12-30 — tap to review.",
            BillReminderScheduler.redactFinancialDetail("Due 2026-12-30 • ₹1,250.00"),
        )
        assertEquals(
            "Tap to review in PaisaBachao.",
            BillReminderScheduler.redactFinancialDetail("₹450.00 at Swiggy (PhonePe) — tap to review."),
        )
        assertEquals(
            "Tap to review in PaisaBachao.",
            BillReminderScheduler.redactFinancialDetail("90% of budget used."),
        )
        assertEquals(
            "Due 2026-12-30 — tap to review.",
            BillReminderScheduler.redactFinancialDetail("Due 2026-12-30 — tap to review."),
        )
    }

    @Test
    fun shouldDeliverNotification_enforcesScopePausePermissionAndDedupe() {
        // Active, permitted, matching scope -> allowed
        assertTrue(
            BillReminderScheduler.shouldDeliverNotification(
                activeScopeId = "user-a",
                requestedScopeId = "user-a",
                alertsEnabled = true,
                canPost = true,
                isTest = false,
                dedupeKey = "bill:b1:2026-12-30",
                deliveredKeys = emptySet(),
            ),
        )
        // Signed out (empty active scope) -> blocked
        assertFalse(
            BillReminderScheduler.shouldDeliverNotification(
                activeScopeId = "",
                requestedScopeId = "user-a",
                alertsEnabled = true,
                canPost = true,
                isTest = false,
                dedupeKey = "bill:b1:2026-12-30",
                deliveredKeys = emptySet(),
            ),
        )
        // Account switch mismatch -> blocked
        assertFalse(
            BillReminderScheduler.shouldDeliverNotification(
                activeScopeId = "user-b",
                requestedScopeId = "user-a",
                alertsEnabled = true,
                canPost = true,
                isTest = false,
                dedupeKey = "bill:b1:2026-12-30",
                deliveredKeys = emptySet(),
            ),
        )
        // Paused -> regular alert blocked, manual test still allowed for matching scope with OS permission
        assertFalse(
            BillReminderScheduler.shouldDeliverNotification(
                activeScopeId = "user-a",
                requestedScopeId = "user-a",
                alertsEnabled = false,
                canPost = true,
                isTest = false,
                dedupeKey = "bill:b1:2026-12-30",
                deliveredKeys = emptySet(),
            ),
        )
        assertTrue(
            BillReminderScheduler.shouldDeliverNotification(
                activeScopeId = "user-a",
                requestedScopeId = "user-a",
                alertsEnabled = false,
                canPost = true,
                isTest = true,
                dedupeKey = "test:1",
                deliveredKeys = emptySet(),
            ),
        )
        // OS permission revoked -> blocked even for test
        assertFalse(
            BillReminderScheduler.shouldDeliverNotification(
                activeScopeId = "user-a",
                requestedScopeId = "user-a",
                alertsEnabled = true,
                canPost = false,
                isTest = true,
                dedupeKey = "test:1",
                deliveredKeys = emptySet(),
            ),
        )
        // Already delivered today -> blocked
        assertFalse(
            BillReminderScheduler.shouldDeliverNotification(
                activeScopeId = "user-a",
                requestedScopeId = "user-a",
                alertsEnabled = true,
                canPost = true,
                isTest = false,
                dedupeKey = "bill:b1:2026-12-30",
                deliveredKeys = setOf("bill:b1:2026-12-30"),
            ),
        )
    }
}
