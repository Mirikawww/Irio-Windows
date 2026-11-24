package com.irio

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import java.io.File
import java.nio.file.AtomicMoveNotSupportedException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import org.json.JSONObject

internal const val CHAT_IDLE_TIMEOUT_MILLIS = 2 * 60 * 60 * 1_000L
internal const val CHAT_IDLE_CHECKPOINT_MILLIS = 30_000L

internal val LocalChatIdleTracker = staticCompositionLocalOf<ChatIdleTracker?> { null }

internal fun chatIdleExpired(lastInteractionElapsedMillis: Long, nowElapsedMillis: Long): Boolean =
    nowElapsedMillis - lastInteractionElapsedMillis >= CHAT_IDLE_TIMEOUT_MILLIS

/** Tracks user activity across the chat and settings surfaces; stores only the last activity time. */
internal class ChatIdleTracker(
    private val stateFile: File = AppPaths.chatIdleFile,
    private val wallClock: () -> Long = System::currentTimeMillis,
    private val elapsedClock: () -> Long = { System.nanoTime() / 1_000_000L },
) {
    private var lastInteractionWallMillis: Long
    private var lastInteractionElapsedMillis: Long
    private var lastCheckpointElapsedMillis: Long
    private var dirty = false
    private var resetPendingState by mutableStateOf(false)
    val resetPending: Boolean get() = resetPendingState

    init {
        val nowWall = wallClock()
        val nowElapsed = elapsedClock()
        val savedWall = runCatching {
            JSONObject(stateFile.readText()).optLong("lastInteractionWallMillis").takeIf { it > 0L }
        }.getOrNull()
        val age = savedWall?.let { (nowWall - it).coerceIn(0L, CHAT_IDLE_TIMEOUT_MILLIS) } ?: 0L
        lastInteractionWallMillis = nowWall - age
        lastInteractionElapsedMillis = nowElapsed - age
        lastCheckpointElapsedMillis = nowElapsed
        resetPendingState = chatIdleExpired(lastInteractionElapsedMillis, nowElapsed)
        if (savedWall == null) {
            dirty = true
            persistNow()
        }
    }

    fun checkTimeout(): Boolean {
        if (!resetPendingState && chatIdleExpired(lastInteractionElapsedMillis, elapsedClock())) {
            resetPendingState = true
        }
        return resetPendingState
    }

    fun remainingUntilTimeoutMillis(): Long =
        if (resetPending) CHAT_IDLE_CHECKPOINT_MILLIS
        else (CHAT_IDLE_TIMEOUT_MILLIS - (elapsedClock() - lastInteractionElapsedMillis)).coerceAtLeast(1L)

    fun recordInteraction() {
        val nowElapsed = elapsedClock()
        if (chatIdleExpired(lastInteractionElapsedMillis, nowElapsed)) checkTimeout()
        lastInteractionElapsedMillis = nowElapsed
        lastInteractionWallMillis = wallClock()
        dirty = true
        persistIfDue()
    }

    fun consumeReset() {
        resetPendingState = false
        lastInteractionElapsedMillis = elapsedClock()
        lastInteractionWallMillis = wallClock()
        dirty = true
        persistNow()
    }

    fun persistIfDue() {
        if (dirty && elapsedClock() - lastCheckpointElapsedMillis >= CHAT_IDLE_CHECKPOINT_MILLIS) {
            persistNow()
        }
    }

    fun persistNow() {
        if (!dirty) return
        val parent = stateFile.absoluteFile.parentFile ?: return
        runCatching {
            parent.mkdirs()
            val temporary = File(parent, stateFile.name + ".tmp")
            temporary.writeText(JSONObject().put("lastInteractionWallMillis", lastInteractionWallMillis).toString())
            try {
                Files.move(
                    temporary.toPath(),
                    stateFile.toPath(),
                    StandardCopyOption.REPLACE_EXISTING,
                    StandardCopyOption.ATOMIC_MOVE,
                )
            } catch (_: AtomicMoveNotSupportedException) {
                Files.move(temporary.toPath(), stateFile.toPath(), StandardCopyOption.REPLACE_EXISTING)
            }
        }.onSuccess {
            dirty = false
            lastCheckpointElapsedMillis = elapsedClock()
        }
    }
}
