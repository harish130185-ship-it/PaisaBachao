package `in`.paisabachao.app

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * Opt-in NotificationListenerService for PaisaBachao.
 * - Strictly inactive until user accepts in-app disclosure, turns feature ON,
 *   selects supported payment/bank apps, has an active signed-in/Guest session,
 *   and grants system Notification Access.
 * - Reads notification extras in memory only; raw text, OTPs, account/card numbers,
 *   and full UPI IDs are NEVER stored, logged, or uploaded.
 */
class PaymentNotificationListenerService : NotificationListenerService() {
    private lateinit var store: SuggestionStore

    override fun onCreate() {
        super.onCreate()
        store = SuggestionStore(this)
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        if (!store.isCaptureActive()) return

        val pkg = sbn.packageName ?: return
        val source = SupportedPaymentSources.findByPackage(pkg) ?: return
        val selectedSources = store.getSelectedSources()
        if (source.id !in selectedSources) return

        val notification = sbn.notification ?: return
        // Skip group summaries and ongoing persistent notifications
        if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return
        if ((notification.flags and Notification.FLAG_ONGOING_EVENT) != 0) return

        val extras = notification.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
        val bodyText = if (!bigText.isNullOrBlank()) {
            bigText
        } else {
            extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()
        }

        val timestampMs = if (sbn.postTime > 0L) sbn.postTime else System.currentTimeMillis()

        // Parse strictly in memory; raw strings are discarded immediately after parse() returns
        val parsed = PaymentNotificationParser.parse(
            packageName = pkg,
            title = title,
            text = bodyText,
            timestampMs = timestampMs,
            enabledSourceIds = selectedSources,
        ) ?: return

        if (store.saveIncomingDraft(parsed)) {
            NotificationEvents.notifyPendingUpdated()
            AppNotificationManager.notifyPaymentDraftDetected(
                context = this,
                scopeId = store.getActiveScopeId(),
                draft = parsed,
            )
        }
    }
}
