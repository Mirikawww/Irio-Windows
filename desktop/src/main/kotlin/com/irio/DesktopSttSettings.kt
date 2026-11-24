package com.irio

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.composables.ui.components.Button
import com.composables.ui.components.ButtonStyle
import com.composables.ui.components.DropdownMenu
import com.composables.ui.components.DropdownMenuPanel
import com.composables.ui.components.DropdownMenuItem
import com.composables.ui.components.Switch
import com.composables.ui.components.Text
import java.util.UUID

@Composable
internal fun DesktopSttSettings() {
    var providers by remember { mutableStateOf(SttStore.loadProviders()) }
    var selectedId by remember { mutableStateOf(SttStore.loadActiveProvider()?.id) }
    var selected by remember { mutableStateOf<SttProviderConfig?>(null) }
    var editing by remember { mutableStateOf(false) }
    SettingsSectionCard {
        Text(tr("语音输入"))
        providers.forEach { provider ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Button(onClick = { selected = provider; editing = true }, modifier = Modifier.weight(1f), style = ButtonStyle.Ghost) {
                    Text(provider.name)
                }
                Button(onClick = {
                    SttStore.saveActiveProvider(provider.id)
                    selectedId = SttStore.loadActiveProvider()?.id
                }, enabled = provider.enabled && provider.apiKey.isNotBlank(),
                    style = if (selectedId == provider.id) ButtonStyle.Secondary else ButtonStyle.Ghost) {
                    Text(tr(if (selectedId == provider.id) "已选择" else "选择"))
                }
                Switch(checked = provider.enabled, onCheckedChange = {
                    SttStore.saveProviderEnabled(provider.id, it)
                    providers = SttStore.loadProviders()
                    selectedId = SttStore.loadActiveProvider()?.id
                })
            }
        }
        Button(onClick = { selected = null; editing = true }, style = ButtonStyle.Secondary) { Text(tr("添加 STT 提供商")) }
    }
    if (editing) {
        val current = selected
        var kind by remember { mutableStateOf(current?.kind ?: SttProviderKind.GROQ) }
        val name = rememberTextFieldState(current?.name.orEmpty())
        val apiKey = rememberTextFieldState(current?.apiKey.orEmpty())
        val language = rememberTextFieldState(current?.language ?: "en")
        IrioAlertDialog(visible = true, onDismissRequest = { editing = false }) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                DialogTitle(tr("STT 提供商"))
                SttKindPicker(kind) { kind = it }
                ProviderField(tr("名称"), name, KeyboardType.Text, trailingSpace = false)
                ProviderField("API Key", apiKey, KeyboardType.Password, mask = true, trailingSpace = false)
                ProviderField(tr("语言代码"), language, KeyboardType.Text, trailingSpace = false)
                key(kind) {
                    val model = rememberTextFieldState(current?.takeIf { it.kind == kind }?.model ?: SttStore.defaultModel(kind))
                    ProviderField(tr("模型 ID"), model, KeyboardType.Text, trailingSpace = false)
                    DialogButtonRow(
                        confirmLabel = tr("保存"),
                        onConfirm = {
                            SttStore.saveProvider(SttProviderConfig(current?.id ?: UUID.randomUUID().toString(), kind,
                                name.text.toString().trim().ifBlank { kind.label }, apiKey.text.toString(),
                                model.text.toString().trim().ifBlank { SttStore.defaultModel(kind) }, current?.enabled ?: true,
                                language.text.toString().trim().ifBlank { "en" }))
                            providers = SttStore.loadProviders()
                            selectedId = SttStore.loadActiveProvider()?.id
                            editing = false
                        },
                        onCancel = { editing = false },
                    )
                }
                if (current != null) {
                    Button(onClick = {
                        SttStore.deleteProvider(current.id)
                        providers = SttStore.loadProviders()
                        selectedId = SttStore.loadActiveProvider()?.id
                        editing = false
                    }, style = ButtonStyle.Destructive) { Text(tr("删除")) }
                }
            }
        }
    }
}

@Composable
private fun SttKindPicker(kind: SttProviderKind, select: (SttProviderKind) -> Unit) {
    var open by remember { mutableStateOf(false) }
    DropdownMenu(expanded = open, onExpandedChange = { open = it }, panel = {
        DropdownMenuPanel {
            SttProviderKind.entries.forEach { option ->
                DropdownMenuItem(onClick = { select(option); open = false }) { Text(option.label) }
            }
        }
    }) {
        Button(onClick = { open = !open }, style = ButtonStyle.Secondary) { Text(kind.label) }
    }
}
