package com.irio

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.ui.components.Switch
import com.composables.ui.components.Text
import com.composables.ui.theme.colors
import com.composables.ui.theme.mutedColor
import com.composables.ui.theme.onPanelColor
import com.composeunstyled.theme.Theme

@Composable
fun LinuxSandboxSettingsScreen(onBack: () -> Unit) {
    val layout = remember { DesktopLinuxSession.layout() }
    var enabled by remember { mutableStateOf(LinuxSandboxStore.loadEnabled(layout.stateFile)) }
    var background by remember { mutableStateOf(LinuxSandboxStore.loadBackgroundEnabled(layout.stateFile)) }
    var commands by remember { mutableIntStateOf(LinuxSandboxStore.loadCommandsPerCall(layout.stateFile)) }
    val wsl = remember { DesktopLinuxSession.wslAvailable() }
    val content = Theme[colors][onPanelColor]
    SettingsHazeScaffold(title = tr("Linux 沙盒"), onBack = onBack) { top, bottom ->
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(top = top, bottom = bottom)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text(
                if (wsl) tr("命令在本机 WSL 里运行，文件留在沙箱 home。") else tr("没有检测到可用的 WSL。先安装 WSL，再打开这个开关。"),
                color = Theme[colors][mutedColor],
                fontSize = 14.sp,
                lineHeight = 20.sp,
            )
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(tr("提供给模型"), Modifier.weight(1f), color = content)
                Switch(
                    checked = enabled,
                    enabled = wsl || enabled,
                    onCheckedChange = { value ->
                        if (value && !DesktopLinuxSession.wslAvailable()) return@Switch
                        enabled = value
                        LinuxSandboxStore.saveEnabled(layout.stateFile, value)
                        if (value) DesktopLinuxSession.home()
                    },
                )
            }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(tr("后台命令"), Modifier.weight(1f), color = content)
                Switch(
                    checked = background,
                    onCheckedChange = { value ->
                        background = value
                        LinuxSandboxStore.saveBackgroundEnabled(layout.stateFile, value)
                    },
                )
            }
            SettingsSlider(
                label = tr("每次命令上限"),
                value = commands,
                valueRange = LinuxSandboxStore.COMMANDS_UNLIMITED..LinuxSandboxStore.COMMANDS_MAX,
                valueLabel = { if (it == LinuxSandboxStore.COMMANDS_UNLIMITED) tr("不限") else it.toString() },
                onValueChange = { commands = it },
                onValueChangeFinished = { LinuxSandboxStore.saveCommandsPerCall(layout.stateFile, commands) },
            )
        }
    }
}
