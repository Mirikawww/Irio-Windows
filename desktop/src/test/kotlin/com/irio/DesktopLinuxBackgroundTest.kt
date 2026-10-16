package com.irio

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class DesktopLinuxBackgroundTest {
    @Test
    fun listShowsRunningAndFinishedCommands() {
        val text = desktopLinuxBackgroundList(
            listOf(
                tracked("a1", "echo hi", running = true),
                tracked("b2", "sleep 1", running = false, exitCode = 0),
            ),
        )
        assertTrue(text.startsWith("运行中 1 条"))
        assertTrue(text.contains("a1  echo hi  运行中"))
        assertTrue(text.contains("已结束 1 条"))
        assertTrue(text.contains("b2  sleep 1  退出码 0"))
    }

    @Test
    fun statusIncludesOutputAndExitCode() {
        val text = desktopLinuxBackgroundStatus(
            tracked("a1", "echo hi", running = false, exitCode = 0, output = "hi", stopped = false),
        )
        assertEquals(
            "编号 a1\n命令：echo hi\n状态：已结束\n退出码 0\n输出：\nhi",
            text,
        )
    }

    @Test
    fun missingStatusNamesTheGap() {
        assertEquals("没有这条后台命令。", desktopLinuxBackgroundStatus(null))
        assertEquals("没有后台命令。", desktopLinuxBackgroundList(emptyList()))
    }

    @Test
    fun terminalEventFollowsLiveOutput() {
        val live = linuxBackgroundTerminalEvent(tracked("a1", "echo hi", running = true, output = "hi"))
        assertEquals(DesktopLinuxShellTool.NAME, live.toolName)
        assertTrue(live.live)
        assertEquals("$ echo hi\nhi", live.content)

        val done = linuxBackgroundTerminalEvent(
            tracked("a1", "echo hi", running = false, exitCode = 0, output = "hi"),
        )
        assertTrue(!done.live)
        assertTrue(done.content.contains("退出码 0"))
    }

    private fun tracked(
        id: String,
        command: String,
        running: Boolean,
        exitCode: Int? = null,
        output: String = "",
        stopped: Boolean = false,
    ) = DesktopLinuxTracked(
        id = id,
        command = command,
        output = output,
        truncated = false,
        running = running,
        exitCode = exitCode,
        stopped = stopped,
    )
}
