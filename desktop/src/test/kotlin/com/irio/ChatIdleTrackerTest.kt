package com.irio

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ChatIdleTrackerTest {
    @get:Rule
    val temporaryFolder = TemporaryFolder()

    @Test
    fun timeoutRequestsResetAndExplicitConversationConsumesIt() {
        val file = File(temporaryFolder.root, "chat_idle.json")
        var wall = 10_000_000L
        var elapsed = 2_000L
        val tracker = ChatIdleTracker(file, { wall }, { elapsed })

        elapsed += CHAT_IDLE_TIMEOUT_MILLIS
        wall += CHAT_IDLE_TIMEOUT_MILLIS

        assertTrue(tracker.checkTimeout())
        tracker.consumeReset()
        assertFalse(tracker.resetPending)
    }

    @Test
    fun activityBeforeTimeoutMovesDeadline() {
        val file = File(temporaryFolder.root, "chat_idle.json")
        var wall = 20_000_000L
        var elapsed = 5_000L
        val tracker = ChatIdleTracker(file, { wall }, { elapsed })

        elapsed += CHAT_IDLE_TIMEOUT_MILLIS - 1L
        wall += CHAT_IDLE_TIMEOUT_MILLIS - 1L
        tracker.recordInteraction()
        elapsed += CHAT_IDLE_TIMEOUT_MILLIS - 1L

        assertFalse(tracker.checkTimeout())
    }

    @Test
    fun persistedWallClockRestoresIdleAgeAcrossRestart() {
        val file = File(temporaryFolder.root, "chat_idle.json")
        var wall = 30_000_000L
        var elapsed = 8_000L
        ChatIdleTracker(file, { wall }, { elapsed }).persistNow()

        wall += CHAT_IDLE_TIMEOUT_MILLIS
        elapsed = 1_000L // New monotonic-clock origin after restart.
        val restored = ChatIdleTracker(file, { wall }, { elapsed })

        assertTrue(restored.resetPending)
    }
}
