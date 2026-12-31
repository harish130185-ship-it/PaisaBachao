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
}
