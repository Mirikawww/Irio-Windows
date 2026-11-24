package com.irio

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.DeleteSweep
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.Upload
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.ui.components.Button
import com.composables.ui.components.ButtonSize
import com.composables.ui.components.ButtonStyle
import com.composables.ui.components.DropdownMenu
import com.composables.ui.components.DropdownMenuAlignment
import com.composables.ui.components.DropdownMenuItem
import com.composables.ui.components.DropdownMenuPanel
import com.composables.ui.components.Icon
import com.composables.ui.components.IconButton
import com.composables.ui.components.Switch
import com.composables.ui.components.Text
import com.composables.ui.theme.colors
import com.composables.ui.theme.mutedColor
import com.composables.ui.theme.onPanelColor
import com.composables.ui.theme.panelColor
import com.composeunstyled.theme.Theme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun OtherSettingsScreen(onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var showClearHistoryDialog by remember { mutableStateOf(false) }
    var pendingImport by remember { mutableStateOf<java.io.File?>(null) }
    var importOverwrite by remember { mutableStateOf(true) }
    var importModeMenuOpen by remember { mutableStateOf(false) }
    var importing by remember { mutableStateOf(false) }
    var importError by remember { mutableStateOf<String?>(null) }
    var exportSucceeded by remember { mutableStateOf(false) }
    SettingsPageScaffold(
        title = tr("其他"),
        onBack = onBack,
    ) {
        val retryOptions = ThemeStore.retryOptions
        SettingsSectionCard {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(tr("自动重试"), Modifier.weight(1f), color = Theme[colors][onPanelColor])
                Switch(
                    checked = retryOptions.enabled,
                    onCheckedChange = { ThemeStore.saveRetryOptions(retryOptions.copy(enabled = it)) },
                )
            }
            AnimatedVisibility(retryOptions.enabled) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    SettingsSlider(
                        label = tr("最大重试次数"),
                        value = retryOptions.limit,
                        valueRange = 1..20,
                        onValueChange = { ThemeStore.saveRetryOptions(ThemeStore.retryOptions.copy(maxRetries = it)) },
                    )
                    SettingsSlider(
                        label = tr("重试冷却时间"),
                        value = retryOptions.cooldown,
                        valueRange = 0..300,
                        valueLabel = { "${it}s" },
                        onValueChange = { ThemeStore.saveRetryOptions(ThemeStore.retryOptions.copy(cooldownSeconds = it)) },
                    )
                }
            }
        }
        Spacer(Modifier.height(12.dp))
        ListRowButton(
            label = tr("删除所有历史"),
            icon = Icons.Rounded.DeleteSweep,
            onClick = { showClearHistoryDialog = true },
        )
        Spacer(Modifier.height(12.dp))
        ListRowButton(
            label = tr("导出数据"),
            icon = Icons.Rounded.Upload,
            experimental = true,
            onClick = {
                FilePickers.saveBackup("irio-${System.currentTimeMillis()}.irio")?.let { file ->
                    scope.launch {
                        val error = withContext(Dispatchers.IO) {
                            runCatching { file.outputStream().use(BackupStore::export) }.exceptionOrNull()
                        }
                        if (error == null) exportSucceeded = true
                        else importError = error.message ?: tr("导出失败")
                    }
                }
            },
        )
        Spacer(Modifier.height(12.dp))
        ListRowButton(
            label = tr("导入数据"),
            icon = Icons.Rounded.Download,
            experimental = true,
            onClick = {
                FilePickers.openBackup()?.let { file ->
                    if (!BackupFileValidation.isIrioFile(file.name)) {
                        importError = tr("只能导入 .irio 格式的备份文件")
                    } else {
                        importOverwrite = true
                        pendingImport = file
                    }
                }
            },
        )
    }

    IrioAlertDialog(visible = exportSucceeded, onDismissRequest = { exportSucceeded = false }) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            DialogTitle(tr("导出完成"))
            Text(tr("备份包含 API 密钥和集成凭据，请妥善保存。"))
            Button(onClick = { exportSucceeded = false }, modifier = Modifier.align(Alignment.End)) {
                Text(tr("确定"))
            }
        }
    }
    IrioAlertDialog(
        visible = showClearHistoryDialog,
        onDismissRequest = { showClearHistoryDialog = false },
        backgroundColor = Theme[colors][panelColor],
        contentColor = Theme[colors][onPanelColor],
    ) {
        Column {
            DialogTitle(tr("删除所有历史"))
            Spacer(Modifier.height(12.dp))
            Text(tr("确定要删除所有历史聊天记录吗？此操作无法撤销。"))
            Spacer(Modifier.height(16.dp))
            DialogButtonRow(
                confirmLabel = tr("删除"),
                onConfirm = {
                    VideoGenerationJobs.forgetAll()
                    ConversationStore.deleteAll()
                    showClearHistoryDialog = false
                },
                onCancel = { showClearHistoryDialog = false },
                confirmStyle = ButtonStyle.Destructive,
            )
        }
    }

    IrioAlertDialog(
        visible = pendingImport != null,
        onDismissRequest = { pendingImport = null },
        backgroundColor = Theme[colors][panelColor],
        contentColor = Theme[colors][onPanelColor],
    ) {
        Column {
            DialogTitle(tr("恢复数据"))
            Spacer(Modifier.height(12.dp))
            DropdownMenu(
                expanded = importModeMenuOpen,
                onExpandedChange = { importModeMenuOpen = it },
                modifier = Modifier.fillMaxWidth(),
                alignment = DropdownMenuAlignment.End,
                panel = {
                    DropdownMenuPanel {
                        DropdownMenuItem(
                            onClick = { importOverwrite = false; importModeMenuOpen = false },
                            modifier = Modifier.fillMaxWidth(),
                        ) { Text(tr("增量恢复")) }
                        DropdownMenuItem(
                            onClick = { importOverwrite = true; importModeMenuOpen = false },
                            modifier = Modifier.fillMaxWidth(),
                        ) { Text(tr("覆盖恢复")) }
                    }
                },
            ) {
                val interactionSource = remember { MutableInteractionSource() }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable(interactionSource = interactionSource, indication = null) {
                            importModeMenuOpen = !importModeMenuOpen
                        },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(tr("恢复方式"), color = Theme[colors][onPanelColor])
                        Text(
                            if (importOverwrite) tr("覆盖恢复") else tr("增量恢复"),
                            color = Theme[colors][mutedColor],
                            fontSize = 13.sp,
                        )
                    }
                    IconButton(
                        onClick = { importModeMenuOpen = !importModeMenuOpen },
                        style = ButtonStyle.Ghost,
                        buttonSize = ButtonSize.Small,
                        shape = ContinuousCapsule,
                        modifier = Modifier.size(32.dp),
                        interactionSource = interactionSource,
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.KeyboardArrowDown,
                            contentDescription = tr("选择恢复方式"),
                            tint = Theme[colors][onPanelColor],
                            modifier = Modifier.size(20.dp),
                        )
                    }
                }
            }
            Spacer(Modifier.height(16.dp))
            DialogButtonRow(
                confirmLabel = tr("确认恢复"),
                onConfirm = {
                    val file = pendingImport ?: return@DialogButtonRow
                    val overwrite = importOverwrite
                    pendingImport = null
                    importing = true
                    scope.launch(Dispatchers.IO) {
                        val result = runCatching {
                            file.inputStream().use { BackupStore.import(it, overwrite = overwrite) }
                        }.getOrElse { BackupImportResult(false, it.message ?: tr("恢复失败")) }
                        withContext(Dispatchers.Main) {
                            importing = false
                            if (!result.success) importError = result.message
                        }
                    }
                },
                onCancel = { pendingImport = null },
            )
        }
    }

    IrioAlertDialog(
        visible = importing,
        onDismissRequest = {},
        backgroundColor = Theme[colors][panelColor],
        contentColor = Theme[colors][onPanelColor],
    ) {
        Column {
            DialogTitle(tr("正在恢复数据"))
        }
    }

    IrioAlertDialog(
        visible = importError != null,
        onDismissRequest = { importError = null },
        backgroundColor = Theme[colors][panelColor],
        contentColor = Theme[colors][onPanelColor],
    ) {
        Column {
            DialogTitle(tr("恢复失败"))
            Spacer(Modifier.height(12.dp))
            Text(importError.orEmpty())
            Spacer(Modifier.height(16.dp))
            DialogButtonRow(
                confirmLabel = tr("关闭"),
                onConfirm = { importError = null },
                onCancel = { importError = null },
            )
        }
    }
}

@Composable
internal fun SettingsPageScaffold(
    title: String,
    onBack: () -> Unit,
    body: @Composable () -> Unit,
) {
    SettingsHazeScaffold(title = title, onBack = onBack) { topInset, bottomInset ->
        Column(
            Modifier
                .fillMaxSize()
                .padding(bottom = bottomInset)
                .verticalScroll(rememberScrollState())
                .padding(top = topInset)
                .padding(16.dp),
        ) { body() }
    }
}