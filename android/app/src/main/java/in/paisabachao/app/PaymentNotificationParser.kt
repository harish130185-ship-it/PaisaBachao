package `in`.paisabachao.app

import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import kotlin.math.abs
import kotlin.math.roundToLong

data class SanitizedSuggestionDraft(
    val id: String,
    val amount: Double,
    val merchant: String,
    val sourceAppId: String,
    val sourceLabel: String,
    val mergedSources: List<String>,
    val paymentMethod: String,
    val category: String,
    val occurredAt: String,
    val date: String,
    val dateNeedsConfirmation: Boolean = false,
    val dateSource: String = "notification_time",
    val refHash: String?,
    val mergedRefHashes: List<String>,
    val possibleDuplicate: Boolean,
    val duplicateGroupId: String?,
    val duplicateReason: String?,
)

data class MergeOutcome(
    val drafts: List<SanitizedSuggestionDraft>,
    val status: String, // "added", "added_possible_duplicate", "merged_verified_ref", "already_approved"
)

/**
 * Pure on-device parser & deduplicator.
 * - Zero Android framework dependencies (directly JVM unit-testable).
 * - Zero logging.
 * - Raw notification text, OTPs, account/card numbers, and full UPI IDs are NEVER retained.
 */
object PaymentNotificationParser {
    const val DUPLICATE_WINDOW_MS: Long = 15L * 60L * 1000L

    private val OTP_BLOCK_RE = Regex(
        """\b(otp|one[\s-]?time[\s-]?password|verification\s+code|login\s+code|security\s+code|mpin|upi\s*pin|cvv|2fa|passcode|do\s+not\s+share|secret\s+code|reset\s+password|enter\s+code)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val INCOMING_BLOCK_RE = Regex(
        """\b(received|credited|deposited|sent\s+you|paid\s+you|added\s+to\s+your|credit\s+alert|cashback|reward|won\s+₹|won\s+rs)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val REFUND_BLOCK_RE = Regex(
        """\b(refund|refunded|reversal|reversed|auto[\s-]?reversal|chargeback|money\s+back)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val REQUEST_BLOCK_RE = Regex(
        """\b(request(?:ed|ing)?|collect\s+request|approve\s+payment|mandate\s+created|autopay\s+scheduled|payment\s+reminder|bill\s+generated|due\s+on|will\s+be\s+debited|to\s+pay\s+click)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val FAILED_OR_PENDING_BLOCK_RE = Regex(
        """\b(failed|declined|unsuccessful|pending|processing|initiated|in\s+progress|cancelled|canceled|timed?\s*out|expired|not\s+completed|could\s+not|unable\s+to|insufficient|rejected|on\s+hold)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val OUTGOING_SUCCESS_RE = Regex(
        """\b(paid|debited|spent|sent|transferred|purchase\s+of|payment\s+successful|txn\s+successful|completed)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val BALANCE_CLAUSE_RE = Regex(
        """\b(?:avl\.?|available|closing|updated|current|rem\.?|remaining|total)\s+(?:bal(?:ance)?|limit)\s*[:\-]?\s*(?:is\s*)?(?:₹|rs\.?|inr)?\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?""",
        RegexOption.IGNORE_CASE,
    )
    private val CURRENCY_AMOUNT_RE = Regex(
        """(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)""",
        RegexOption.IGNORE_CASE,
    )
    private val VERIFIED_REF_RE = Regex(
        """\b(?:utr(?:\s*no\.?)?|upi\s*ref(?:\s*no\.?)?|ref(?:\s*no\.?|\s*id)?|reference(?:\s*no\.?|\s*id)?|rrn|txn\s*id|transaction\s*id)\s*[:#\-]?\s*([a-z0-9]{8,24})\b""",
        RegexOption.IGNORE_CASE,
    )
    private val MERCHANT_PATTERNS = listOf(
        Regex("""\bpaid\s+(?:₹|rs\.?|inr)\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?\s+to\s+([^,|\n]{2,80})""", RegexOption.IGNORE_CASE),
        Regex("""\bsent\s+(?:₹|rs\.?|inr)\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?\s+to\s+([^,|\n]{2,80})""", RegexOption.IGNORE_CASE),
        Regex("""\bspent\s+(?:₹|rs\.?|inr)\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?\s+(?:at|on)\s+([^,|\n]{2,80})""", RegexOption.IGNORE_CASE),
        Regex("""\bdebited.*?\b(?:to|at|towards|info:?)\s+([^,|\n]{2,80})""", RegexOption.IGNORE_CASE),
        Regex("""\bto\s+([^,|\n]{2,80})""", RegexOption.IGNORE_CASE),
        Regex("""\bat\s+([^,|\n]{2,80})""", RegexOption.IGNORE_CASE),
    )
    private val MERCHANT_STOP_RE = Regex(
        """\b(on|via|ref|utr|rrn|txn|transaction|using|from|a/c|acct|account|card|upi|bal|avl|available|if\s+not|not\s+you|successful|successfully|completed|ending)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val GENERIC_MERCHANT_RE = Regex(
        """^(your|account|bank|a/c|card|upi|merchant|payment|user|self|wallet|inr|rs)$""",
        RegexOption.IGNORE_CASE,
    )
    private val CATEGORY_RULES: List<Pair<String, Regex>> = listOf(
        "Grocery" to Regex("""\b(blinkit|zepto|instamart|bigbasket|dmart|jiomart|grocer|kirana|mart|supermarket)\b""", RegexOption.IGNORE_CASE),
        "Food" to Regex("""\b(swiggy|zomato|restaurant|cafe|coffee|bakery|hotel|dhaba|pizza|burger|starbucks)\b""", RegexOption.IGNORE_CASE),
        "Petrol" to Regex("""\b(petrol|diesel|fuel|hpcl|bpcl|iocl|indian\s*oil|shell|bharat\s*petro)\b""", RegexOption.IGNORE_CASE),
        "Travel" to Regex("""\b(uber|ola|rapido|irctc|metro|indigo|makemytrip|redbus|toll|fastag)\b""", RegexOption.IGNORE_CASE),
        "Medicine" to Regex("""\b(apollo|pharmeasy|1mg|medplus|pharmacy|chemist|hospital|clinic|medical)\b""", RegexOption.IGNORE_CASE),
        "Electricity" to Regex("""\b(bescom|mahavitaran|tata\s*power|electricity|power\s*bill|bses|adani\s*elec)\b""", RegexOption.IGNORE_CASE),
        "Mobile" to Regex("""\b(jio|airtel|vodafone|bsnl|recharge|broadband|fibernet)\b""", RegexOption.IGNORE_CASE),
        "Shopping" to Regex("""\b(amazon|flipkart|myntra|ajio|meesho|nykaa|croma|reliance\s*digital)\b""", RegexOption.IGNORE_CASE),
        "Entertainment" to Regex("""\b(netflix|spotify|hotstar|prime\s*video|bookmyshow|pvr|inox|youtube)\b""", RegexOption.IGNORE_CASE),
    )

    fun sha256HexPrefix(input: String, length: Int = 24): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        val sb = StringBuilder(digest.size * 2)
        for (b in digest) {
            sb.append(String.format(Locale.US, "%02x", b))
        }
        return sb.toString().take(length)
    }

    fun sanitizeMerchantName(raw: String?): String {
        if (raw.isNullOrBlank()) return ""
        var cleaned = raw.trim()

        // Strip full UPI IDs BEFORE period splitting so "name.12@okbank" is completely removed
        cleaned = cleaned.replace(Regex("""\S+@\S+"""), " ")

        val sentMatch = Regex("""\.(?:\s|$)""").find(cleaned)
        if (sentMatch != null) {
            cleaned = cleaned.substring(0, sentMatch.range.first).trim()
        }

        val stopMatch = MERCHANT_STOP_RE.find(cleaned)
        if (stopMatch != null) {
            cleaned = cleaned.substring(0, stopMatch.range.first).trim()
        }

        cleaned = cleaned
            .replace(Regex("""\b(?:x+|\*{2,})\s*\d{2,6}\b""", RegexOption.IGNORE_CASE), "")
            .replace(Regex("""\b\+?\d[\d\s\-]{5,}\d\b"""), "")
            .replace(Regex("""[^\p{L}\p{N}\s&'.-]"""), " ")
            .replace(Regex("""\s+"""), " ")
            .trim(' ', '-', '\u2013', '\u2014', ':', ';', ',', '.', '/')

        if (cleaned.length < 2) return ""
        if (GENERIC_MERCHANT_RE.matches(cleaned)) return ""
        return cleaned.take(48)
    }

    private fun extractVerifiedRefHash(text: String): String? {
        val raw = VERIFIED_REF_RE.find(text)?.groupValues?.getOrNull(1)?.trim()?.uppercase(Locale.US)
        if (raw.isNullOrEmpty() || raw.length < 8) return null
        return sha256HexPrefix(raw, 24)
    }

    private fun parseSingleAmount(combined: String): Double? {
        val withoutBalances = BALANCE_CLAUSE_RE.replace(combined, " ")
        val paiseSet = linkedSetOf<Long>()
        var firstRounded: Double? = null

        for (match in CURRENCY_AMOUNT_RE.findAll(withoutBalances)) {
            val num = match.groupValues[1].replace(",", "").toDoubleOrNull() ?: continue
            if (!num.isFinite() || num <= 0.0) continue
            val paise = (num * 100.0).roundToLong()
            if (paise <= 0L) continue
            paiseSet.add(paise)
            if (firstRounded == null) {
                firstRounded = paise / 100.0
            }
        }
        // Require strictly one unambiguous transaction amount
        if (paiseSet.size != 1) return null
        return firstRounded
    }

    private fun suggestCategory(merchant: String): String {
        if (merchant.isEmpty()) return "Other"
        for ((cat, regex) in CATEGORY_RULES) {
            if (regex.containsMatchIn(merchant)) return cat
        }
        return "Other"
    }

    private val MONTH_MAP: Map<String, Int> = mapOf(
        "jan" to 1, "january" to 1,
        "feb" to 2, "february" to 2,
        "mar" to 3, "march" to 3,
        "apr" to 4, "april" to 4,
        "may" to 5,
        "jun" to 6, "june" to 6,
        "jul" to 7, "july" to 7,
        "aug" to 8, "august" to 8,
        "sep" to 9, "sept" to 9, "september" to 9,
        "oct" to 10, "october" to 10,
        "nov" to 11, "november" to 11,
        "dec" to 12, "december" to 12,
    )
    private val ISO_DATE_RE = Regex("""\b(20\d{2})-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\b""")
    private val ALPHA_DATE_RE = Regex(
        """\b(0?[1-9]|[12]\d|3[01])[\s\-/](jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[\s\-/](\d{2,4})\b""",
        RegexOption.IGNORE_CASE,
    )
    private val NUMERIC_DATE_RE = Regex("""\b(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](\d{2,4})\b""")
    private val YEARLESS_ALPHA_DATE_RE = Regex(
        """\b(0?[1-9]|[12]\d|3[01])[\s\-/](jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?![\s\-/]\d|\w)""",
        RegexOption.IGNORE_CASE,
    )

    private fun isValidCalendarDate(year: Int, month: Int, day: Int): Boolean {
        if (year !in 2000..2100 || month !in 1..12 || day !in 1..31) return false
        val cal = java.util.Calendar.getInstance(TimeZone.getTimeZone("UTC"))
        cal.isLenient = false
        return try {
            cal.set(year, month - 1, day, 12, 0, 0)
            cal.get(java.util.Calendar.YEAR) == year &&
                cal.get(java.util.Calendar.MONTH) == month - 1 &&
                cal.get(java.util.Calendar.DAY_OF_MONTH) == day
        } catch (_: Exception) {
            false
        }
    }

    private fun formatIsoDate(year: Int, month: Int, day: Int): String =
        String.format(Locale.US, "%04d-%02d-%02d", year, month, day)

    private fun extractTransactionDate(combined: String, timestampMs: Long): Triple<String, Boolean, String> {
        val notifDate = formatDateIst(timestampMs)

        ISO_DATE_RE.find(combined)?.let { m ->
            val y = m.groupValues[1].toInt()
            val mo = m.groupValues[2].toInt()
            val d = m.groupValues[3].toInt()
            if (isValidCalendarDate(y, mo, d)) {
                return Triple(formatIsoDate(y, mo, d), false, "alert_text")
            }
        }

        ALPHA_DATE_RE.find(combined)?.let { m ->
            val d = m.groupValues[1].toInt()
            val mo = MONTH_MAP[m.groupValues[2].lowercase(Locale.US)] ?: 0
            val rawY = m.groupValues[3].toInt()
            val y = if (rawY < 100) 2000 + rawY else rawY
            if (isValidCalendarDate(y, mo, d)) {
                return Triple(formatIsoDate(y, mo, d), false, "alert_text")
            }
        }

        NUMERIC_DATE_RE.find(combined)?.let { m ->
            val d = m.groupValues[1].toInt()
            val mo = m.groupValues[2].toInt()
            val rawY = m.groupValues[3].toInt()
            val y = if (rawY < 100) 2000 + rawY else rawY
            if (isValidCalendarDate(y, mo, d)) {
                return Triple(formatIsoDate(y, mo, d), false, "alert_text")
            }
        }

        YEARLESS_ALPHA_DATE_RE.find(combined)?.let { m ->
            val d = m.groupValues[1].toInt()
            val mo = MONTH_MAP[m.groupValues[2].lowercase(Locale.US)] ?: 0
            val parts = notifDate.split("-").mapNotNull { it.toIntOrNull() }
            if (parts.size == 3 && mo in 1..12) {
                val refY = parts[0]
                val refMo = parts[1]
                val refD = parts[2]
                val inferredY = if (mo > refMo || (mo == refMo && d > refD)) refY - 1 else refY
                if (isValidCalendarDate(inferredY, mo, d)) {
                    val candidate = formatIsoDate(inferredY, mo, d)
                    return if (candidate == notifDate) {
                        Triple(candidate, false, "notification_time")
                    } else {
                        Triple(candidate, true, "inferred_year")
                    }
                }
            }
        }

        return Triple(notifDate, false, "notification_time")
    }

    private fun formatIsoUtc(timestampMs: Long): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        fmt.timeZone = TimeZone.getTimeZone("UTC")
        return fmt.format(Date(timestampMs))
    }

    private fun formatDateIst(timestampMs: Long): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        fmt.timeZone = TimeZone.getTimeZone("Asia/Kolkata")
        return fmt.format(Date(timestampMs))
    }

    private fun parseIsoToMs(iso: String): Long? {
        return try {
            val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
            fmt.timeZone = TimeZone.getTimeZone("UTC")
            fmt.parse(iso)?.time
        } catch (_: Exception) {
            null
        }
    }

    fun parse(
        packageName: String,
        title: String?,
        text: String?,
        timestampMs: Long,
        enabledSourceIds: Set<String>,
    ): SanitizedSuggestionDraft? {
        val source = SupportedPaymentSources.findByPackage(packageName) ?: return null
        if (source.id !in enabledSourceIds) return null

        val combined = "${title.orEmpty()} ${text.orEmpty()}".replace(Regex("""\s+"""), " ").trim()
        if (combined.isEmpty()) return null

        if (OTP_BLOCK_RE.containsMatchIn(combined)) return null
        if (REFUND_BLOCK_RE.containsMatchIn(combined)) return null
        if (REQUEST_BLOCK_RE.containsMatchIn(combined)) return null
        if (FAILED_OR_PENDING_BLOCK_RE.containsMatchIn(combined)) return null
        if (INCOMING_BLOCK_RE.containsMatchIn(combined)) return null
        if (!OUTGOING_SUCCESS_RE.containsMatchIn(combined)) return null

        val amount = parseSingleAmount(combined) ?: return null

        var rawMerchant = ""
        for (pattern in MERCHANT_PATTERNS) {
            val m = pattern.find(combined)
            if (m != null) {
                rawMerchant = m.groupValues[1]
                break
            }
        }

        val merchant = sanitizeMerchantName(rawMerchant)
        val refHash = extractVerifiedRefHash(combined)
        val paymentMethod = when {
            Regex("""\bupi\b""", RegexOption.IGNORE_CASE).containsMatchIn(combined) -> "upi"
            Regex("""\b(?:credit\s+card|debit\s+card|card\s+ending|pos)\b""", RegexOption.IGNORE_CASE).containsMatchIn(combined) -> "card"
            else -> source.defaultMethod
        }
        val paise = (amount * 100.0).roundToLong()
        val id = if (refHash != null) {
            "rev-ref-$refHash"
        } else {
            val nonce = UUID.randomUUID().toString().replace("-", "").take(8)
            "rev-${source.id}-${sha256HexPrefix("${source.id}|$paise|$timestampMs|$merchant|$nonce", 16)}"
        }

        val (txDate, dateNeedsConfirmation, dateSource) = extractTransactionDate(combined, timestampMs)

        return SanitizedSuggestionDraft(
            id = id,
            amount = paise / 100.0,
            merchant = merchant,
            sourceAppId = source.id,
            sourceLabel = source.label,
            mergedSources = listOf(source.label),
            paymentMethod = paymentMethod,
            category = suggestCategory(merchant),
            occurredAt = formatIsoUtc(timestampMs),
            date = txDate,
            dateNeedsConfirmation = dateNeedsConfirmation,
            dateSource = dateSource,
            refHash = refHash,
            mergedRefHashes = if (refHash != null) listOf(refHash) else emptyList(),
            possibleDuplicate = false,
            duplicateGroupId = null,
            duplicateReason = null,
        )
    }

    fun mergeOrFlag(
        existing: List<SanitizedSuggestionDraft>,
        approvedRefHashes: Set<String>,
        incoming: SanitizedSuggestionDraft,
        duplicateWindowMs: Long = DUPLICATE_WINDOW_MS,
    ): MergeOutcome {
        if (incoming.refHash != null && incoming.refHash in approvedRefHashes) {
            return MergeOutcome(existing, "already_approved")
        }

        if (incoming.refHash != null) {
            val idx = existing.indexOfFirst {
                it.refHash == incoming.refHash || incoming.refHash in it.mergedRefHashes
            }
            if (idx != -1) {
                val target = existing[idx]
                val mergedSources = (target.mergedSources + incoming.mergedSources).distinct()
                val mergedRefs = (target.mergedRefHashes + incoming.mergedRefHashes).distinct()
                val adoptIncomingDate =
                    target.dateNeedsConfirmation && !incoming.dateNeedsConfirmation && incoming.date.isNotBlank()
                val updated = target.copy(
                    merchant = target.merchant.ifEmpty { incoming.merchant },
                    sourceLabel = mergedSources.joinToString(" + "),
                    mergedSources = mergedSources,
                    mergedRefHashes = mergedRefs,
                    date = if (adoptIncomingDate) incoming.date else target.date,
                    dateNeedsConfirmation = if (adoptIncomingDate) false else target.dateNeedsConfirmation,
                    dateSource = if (adoptIncomingDate) incoming.dateSource else target.dateSource,
                    paymentMethod = if (target.paymentMethod == "upi" || incoming.paymentMethod == "upi") "upi" else target.paymentMethod,
                )
                val mutable = existing.toMutableList()
                mutable[idx] = updated
                return MergeOutcome(mutable, "merged_verified_ref")
            }
        }

        // Never treat draft ID as transaction identity without a verified refHash.
        // Verified references already merged above; unreferenced ID collisions stay separate
        // and fall through to possible-duplicate flagging.
        val safeIncoming = if (incoming.refHash == null && existing.any { it.id == incoming.id }) {
            val suffix = UUID.randomUUID().toString().replace("-", "").take(8)
            incoming.copy(id = "${incoming.id}-$suffix")
        } else {
            incoming
        }

        val incomingPaise = (safeIncoming.amount * 100.0).roundToLong()
        val incomingMs = parseIsoToMs(safeIncoming.occurredAt)

        val dupIdx = existing.indexOfFirst { d ->
            val dPaise = (d.amount * 100.0).roundToLong()
            if (dPaise != incomingPaise) return@indexOfFirst false
            val existingMs = parseIsoToMs(d.occurredAt)
            val withinWindow = if (incomingMs != null && existingMs != null) {
                abs(incomingMs - existingMs) <= duplicateWindowMs
            } else {
                d.date == safeIncoming.date
            }
            if (!withinWindow) return@indexOfFirst false
            // Two distinct verified references prove separate transactions
            if (d.refHash != null && safeIncoming.refHash != null && d.refHash != safeIncoming.refHash) {
                return@indexOfFirst false
            }
            true
        }

        if (dupIdx != -1) {
            val matched = existing[dupIdx]
            val groupId = matched.duplicateGroupId ?: "dup-${matched.id}"
            val flaggedIncoming = safeIncoming.copy(
                possibleDuplicate = true,
                duplicateGroupId = groupId,
                duplicateReason = "pending_match",
            )
            val flaggedMatched = matched.copy(
                possibleDuplicate = true,
                duplicateGroupId = groupId,
                duplicateReason = matched.duplicateReason ?: "pending_match",
            )
            val mutable = existing.toMutableList()
            mutable[dupIdx] = flaggedMatched
            return MergeOutcome(listOf(flaggedIncoming) + mutable, "added_possible_duplicate")
        }

        return MergeOutcome(listOf(safeIncoming) + existing, "added")
    }
}
