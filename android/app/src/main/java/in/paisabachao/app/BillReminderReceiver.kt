package `in`.paisabachao.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Fires locally scheduled bill/EMI reminders in the background without Firebase or exact alarm permissions.
 */
class BillReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != ACTION_CHECK_BILLS) return
        AppNotificationManager.runBillReminderCheck(context)
    }

    companion object {
        const val ACTION_CHECK_BILLS = "in.paisabachao.app.ACTION_CHECK_BILLS"
    }
}
