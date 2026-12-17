package `in`.paisabachao.app

import java.util.concurrent.CopyOnWriteArraySet

/**
 * In-process notification bus used strictly to tell the foreground WebView to refresh
 * sanitized pending counts & review rows immediately. Never carries raw alert text or PII.
 */
object NotificationEvents {
    private val listeners = CopyOnWriteArraySet<() -> Unit>()

    fun register(listener: () -> Unit) {
        listeners.add(listener)
    }

    fun unregister(listener: () -> Unit) {
        listeners.remove(listener)
    }

    fun notifyPendingUpdated() {
        for (listener in listeners) {
            try {
                listener()
            } catch (_: Exception) {
                // ignore listener failure
            }
        }
    }
}
