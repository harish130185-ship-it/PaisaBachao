package `in`.paisabachao.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PaymentNotificationParserTest {
    private val baseTime = 1797413400000L // 2026-12-16T09:30:00Z

    @Test
    fun ignoresOtpChatsUnselectedAndNonOutgoingAlerts() {
        val enabled = setOf("gpay", "hdfc")

        assertNull(
            PaymentNotificationParser.parse(
                packageName = "com.phonepe.app",
                title = "Paid ₹250.00 to Zomato",
                text = "UPI Ref 123456789012",
                timestampMs = baseTime,
                enabledSourceIds = enabled,
            ),
        )

        assertNull(
            PaymentNotificationParser.parse(
                packageName = "com.whatsapp",
                title = "Mom",
                text = "Paid ₹500 to Ravi",
                timestampMs = baseTime,
                enabledSourceIds = enabled + "whatsapp",
            ),
        )

        assertNull(
            PaymentNotificationParser.parse(
                packageName = "com.snapwork.hdfc",
                title = "HDFC Bank",
                text = "Your OTP for Rs. 1,200 is 839201. Do not share.",
                timestampMs = baseTime,
                enabledSourceIds = enabled,
            ),
        )

        val blocked = listOf(
            "You received ₹500 from Rahul via UPI",
            "Rs. 2000 credited to A/c XXXX1234",
            "Refund of ₹349 processed for Amazon",
            "Payment of ₹250 to Swiggy reversed",
            "Payment of ₹400 to Blinkit failed",
            "Payment of ₹600 to Zomato is pending",
            "Rahul requested ₹1500 from you",
            "Paid ₹100 or ₹200 unclear alert",
        )
        for (text in blocked) {
            assertNull(
                "Expected ignored for: $text",
                PaymentNotificationParser.parse(
                    packageName = "com.google.android.apps.nbu.paisa.user",
                    title = "Google Pay",
                    text = text,
                    timestampMs = baseTime,
                    enabledSourceIds = enabled,
                ),
            )
        }
    }

    @Test
    fun scrubsUpiIdsAccountCardAndRawText() {
        val parsed = PaymentNotificationParser.parse(
            packageName = "com.snapwork.hdfc",
            title = "HDFC Bank Debit Alert",
            text = "Alert: Rs. 245.50 debited from A/c XXXX9876 card 4111 2222 3333 4444 to ramesh.store99@okhdfcbank on 16-Dec. UPI Ref 435012345678. Avl Bal Rs. 12,400.00",
            timestampMs = baseTime,
            enabledSourceIds = setOf("hdfc"),
        )
        assertNotNull(parsed)
        assertEquals(245.5, parsed!!.amount, 0.001)
        assertEquals("", parsed.merchant)
        assertEquals("upi", parsed.paymentMethod)
        assertNotNull(parsed.refHash)
        val combined = parsed.toString()
        assertFalse(combined.contains("ramesh.store99@okhdfcbank"))
        assertFalse(combined.contains("4111"))
        assertFalse(combined.contains("XXXX9876"))
        assertFalse(combined.contains("435012345678"))
        assertFalse(combined.contains("12,400"))
    }

    @Test
    fun mergesOnVerifiedRefAndFlagsPossibleDuplicateWithoutRef() {
        val gpay = PaymentNotificationParser.parse(
            packageName = "com.google.android.apps.nbu.paisa.user",
            title = "Paid ₹320.00 to Blinkit",
            text = "UPI Ref No 435099887766 successful",
            timestampMs = baseTime,
            enabledSourceIds = setOf("gpay", "hdfc"),
        )!!
        val hdfc = PaymentNotificationParser.parse(
            packageName = "com.snapwork.hdfc",
            title = "HDFC Bank",
            text = "Rs. 320.00 debited from A/c XX4321. UTR: 435099887766",
            timestampMs = baseTime + 30_000L,
            enabledSourceIds = setOf("gpay", "hdfc"),
        )!!

        val first = PaymentNotificationParser.mergeOrFlag(emptyList(), emptySet(), gpay)
        val merged = PaymentNotificationParser.mergeOrFlag(first.drafts, emptySet(), hdfc)
        assertEquals("merged_verified_ref", merged.status)
        assertEquals(1, merged.drafts.size)
        assertEquals(listOf("Google Pay", "HDFC Bank"), merged.drafts[0].mergedSources)
        assertEquals("Blinkit", merged.drafts[0].merchant)
        assertFalse(merged.drafts[0].possibleDuplicate)

        val noRef1 = PaymentNotificationParser.parse(
            packageName = "com.phonepe.app",
            title = "Paid ₹150.00 to Chai Point",
            text = "Payment successful",
            timestampMs = baseTime,
            enabledSourceIds = setOf("phonepe", "icici"),
        )!!
        val noRef2 = PaymentNotificationParser.parse(
            packageName = "com.csam.icici.bank.imobile",
            title = "ICICI Bank",
            text = "Rs. 150.00 debited from your A/c XX1111 via UPI",
            timestampMs = baseTime + 120_000L,
            enabledSourceIds = setOf("phonepe", "icici"),
        )!!

        val dup1 = PaymentNotificationParser.mergeOrFlag(emptyList(), emptySet(), noRef1)
        val dup2 = PaymentNotificationParser.mergeOrFlag(dup1.drafts, emptySet(), noRef2)
        assertEquals("added_possible_duplicate", dup2.status)
        assertEquals(2, dup2.drafts.size)
        assertTrue(dup2.drafts[0].possibleDuplicate)
        assertTrue(dup2.drafts[1].possibleDuplicate)
    }

    @Test
    fun keepsDistinctVerifiedReferencesSeparate() {
        val tx1 = PaymentNotificationParser.parse(
            packageName = "com.google.android.apps.nbu.paisa.user",
            title = "Paid ₹100.00 to Metro",
            text = "UPI Ref 111122223333",
            timestampMs = baseTime,
            enabledSourceIds = setOf("gpay"),
        )!!
        val tx2 = PaymentNotificationParser.parse(
            packageName = "com.google.android.apps.nbu.paisa.user",
            title = "Paid ₹100.00 to Metro",
            text = "UPI Ref 444455556666",
            timestampMs = baseTime + 60_000L,
            enabledSourceIds = setOf("gpay"),
        )!!

        val r1 = PaymentNotificationParser.mergeOrFlag(emptyList(), emptySet(), tx1)
        val r2 = PaymentNotificationParser.mergeOrFlag(r1.drafts, emptySet(), tx2)
        assertEquals("added", r2.status)
        assertEquals(2, r2.drafts.size)
        assertFalse(r2.drafts[0].possibleDuplicate)
        assertFalse(r2.drafts[1].possibleDuplicate)
    }

    @Test
    fun extractsExplicitTransactionDateAndFlagsYearlessOlderDate() {
        val explicit = PaymentNotificationParser.parse(
            packageName = "com.snapwork.hdfc",
            title = "HDFC Bank Debit Alert",
            text = "Rs. 640.00 debited to BigBasket on 12-Dec-2026. UPI Ref 435012121212.",
            timestampMs = baseTime, // 2026-12-16
            enabledSourceIds = setOf("hdfc"),
        )!!
        assertEquals("2026-12-12", explicit.date)
        assertFalse(explicit.dateNeedsConfirmation)
        assertEquals("alert_text", explicit.dateSource)

        val yearlessOlder = PaymentNotificationParser.parse(
            packageName = "com.snapwork.hdfc",
            title = "HDFC Bank Debit Alert",
            text = "Rs. 220.00 debited to Swiggy on 12-Dec.",
            timestampMs = baseTime, // 2026-12-16
            enabledSourceIds = setOf("hdfc"),
        )!!
        assertEquals("2026-12-12", yearlessOlder.date)
        assertTrue(yearlessOlder.dateNeedsConfirmation)
        assertEquals("inferred_year", yearlessOlder.dateSource)
    }

    @Test
    fun keepsSameSecondUnreferencedAlertsSeparateAndFlagged() {
        val a1 = PaymentNotificationParser.parse(
            packageName = "com.google.android.apps.nbu.paisa.user",
            title = "Paid ₹250.00 to Chai Point",
            text = "Payment successful",
            timestampMs = baseTime,
            enabledSourceIds = setOf("gpay"),
        )!!
        val a2 = PaymentNotificationParser.parse(
            packageName = "com.google.android.apps.nbu.paisa.user",
            title = "Paid ₹250.00 to Chai Point",
            text = "Payment successful",
            timestampMs = baseTime,
            enabledSourceIds = setOf("gpay"),
        )!!
        assertTrue(a1.id != a2.id)

        val r1 = PaymentNotificationParser.mergeOrFlag(emptyList(), emptySet(), a1)
        val r2 = PaymentNotificationParser.mergeOrFlag(r1.drafts, emptySet(), a2)
        assertEquals("added_possible_duplicate", r2.status)
        assertEquals(2, r2.drafts.size)
        assertTrue(r2.drafts[0].possibleDuplicate)
        assertTrue(r2.drafts[1].possibleDuplicate)

        // Forced ID collision without verified ref must NOT auto-merge either
        val forced = PaymentNotificationParser.mergeOrFlag(listOf(a1), emptySet(), a1.copy())
        assertEquals("added_possible_duplicate", forced.status)
        assertEquals(2, forced.drafts.size)
        assertTrue(forced.drafts[0].id != forced.drafts[1].id)
    }
}
