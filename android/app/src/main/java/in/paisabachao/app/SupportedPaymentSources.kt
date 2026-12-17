package `in`.paisabachao.app

data class SupportedPaymentSource(
    val id: String,
    val label: String,
    val packageNames: Set<String>,
    val defaultMethod: String,
)

/**
 * Explicit allowlist of supported Indian payment & bank apps.
 * Messaging, SMS/OTP, email, and arbitrary packages are strictly excluded.
 */
object SupportedPaymentSources {
    val ALL: List<SupportedPaymentSource> = listOf(
        SupportedPaymentSource(
            id = "gpay",
            label = "Google Pay",
            packageNames = setOf("com.google.android.apps.nbu.paisa.user"),
            defaultMethod = "upi",
        ),
        SupportedPaymentSource(
            id = "phonepe",
            label = "PhonePe",
            packageNames = setOf("com.phonepe.app"),
            defaultMethod = "upi",
        ),
        SupportedPaymentSource(
            id = "paytm",
            label = "Paytm",
            packageNames = setOf("net.one97.paytm"),
            defaultMethod = "upi",
        ),
        SupportedPaymentSource(
            id = "bhim",
            label = "BHIM UPI",
            packageNames = setOf("in.org.npci.upiapp"),
            defaultMethod = "upi",
        ),
        SupportedPaymentSource(
            id = "amazonpay",
            label = "Amazon Pay",
            packageNames = setOf("in.amazon.mShop.android.shopping"),
            defaultMethod = "upi",
        ),
        SupportedPaymentSource(
            id = "cred",
            label = "CRED",
            packageNames = setOf("com.dreamplug.androidapp"),
            defaultMethod = "card",
        ),
        SupportedPaymentSource(
            id = "hdfc",
            label = "HDFC Bank",
            packageNames = setOf("com.snapwork.hdfc"),
            defaultMethod = "netbanking",
        ),
        SupportedPaymentSource(
            id = "icici",
            label = "ICICI Bank",
            packageNames = setOf("com.csam.icici.bank.imobile"),
            defaultMethod = "netbanking",
        ),
        SupportedPaymentSource(
            id = "sbi",
            label = "SBI",
            packageNames = setOf("com.sbi.lotusintouch", "com.sbi.upi"),
            defaultMethod = "netbanking",
        ),
        SupportedPaymentSource(
            id = "axis",
            label = "Axis Bank",
            packageNames = setOf("com.axis.mobile"),
            defaultMethod = "netbanking",
        ),
        SupportedPaymentSource(
            id = "kotak",
            label = "Kotak Bank",
            packageNames = setOf(
                "com.msf.kbank.mobile",
                "com.kotak811mobilebankingapp.instantsavingsupiscanandpay",
            ),
            defaultMethod = "netbanking",
        ),
        SupportedPaymentSource(
            id = "bob",
            label = "Bank of Baroda",
            packageNames = setOf(
                "com.bankofbaroda.mconnect",
                "com.bob.bobworld",
            ),
            defaultMethod = "netbanking",
        ),
    )

    val VALID_IDS: Set<String> = ALL.map { it.id }.toSet()

    fun findByPackage(packageName: String?): SupportedPaymentSource? {
        val pkg = packageName?.trim().orEmpty()
        if (pkg.isEmpty()) return null
        return ALL.firstOrNull { pkg in it.packageNames }
    }
}
