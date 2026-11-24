package com.irio

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.maxLength
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.ui.components.Button
import com.composables.ui.components.ButtonStyle
import com.composables.ui.components.Switch
import com.composables.ui.components.Text
import com.composables.ui.components.TextField
import com.composables.ui.theme.colors
import com.composables.ui.theme.mutedColor
import com.composables.ui.theme.onPanelColor
import com.composeunstyled.theme.Theme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private data class DesktopToolSetting(
    val name: String,
    val description: String,
    val canDisable: Boolean = true,
)

private fun loadToolSettings(): List<DesktopToolSetting> = buildList {
    val profiles = ToolRegistry.default().providers() + listOf(
        MemoryToolProvider(), SubagentToolProvider(), DesktopLinuxShellToolProvider(),
        ToolGuideProvider(ToolGuideIndex.load()),
        SearchImageToolProvider(),
    )
    for (provider in profiles) {
        val protected = provider.alwaysEnabledToolNames()
        for (schema in provider.definitions(ProviderProtocol.RESPONSES)) {
            val name = schema.getString("name")
            add(DesktopToolSetting(name, schema.optString("description"), name !in protected))
        }
    }
    fun addMcp(prefix: String, tools: List<McpTool>) {
        tools.forEach { add(DesktopToolSetting(prefix + it.name, it.description)) }
    }
    addMcp(GitHubMcpToolProvider.PREFIX, GitHubMcpStore.of().load()?.tools ?: GitHubMcpToolProvider.catalogTools())
    addMcp(TodoistMcpToolProvider.PREFIX, TodoistMcpStore.of().load()?.tools ?: TodoistMcpToolProvider.catalogTools())
    addMcp(IrioDocsMcpToolProvider.PREFIX, IrioDocsMcpStore.tools())
}

@Composable
internal fun ToolSettingsScreen(onBack: () -> Unit) {
    var tools by remember { mutableStateOf(emptyList<DesktopToolSetting>()) }
    var preferences by remember { mutableStateOf(ToolPreferencesStore.load()) }
    var editing by remember { mutableStateOf<DesktopToolSetting?>(null) }
    val content = Theme[colors][onPanelColor]
    val muted = Theme[colors][mutedColor]
    LaunchedEffect(Unit) { tools = withContext(Dispatchers.IO) { loadToolSettings() } }
    SettingsHazeScaffold(title = tr("工具"), onBack = onBack) { top, bottom ->
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, top = top + 12.dp, end = 16.dp, bottom = bottom + 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            items(tools, key = { it.name }) { tool ->
                SettingsSectionCard {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(tool.name, color = content)
                            Text(preferences.descriptions[tool.name] ?: tool.description, color = muted, fontSize = 13.sp, maxLines = 2)
                        }
                        if (tool.canDisable) Switch(checked = preferences.isEnabled(tool.name), onCheckedChange = { enabled ->
                            preferences = ToolPreferencesStore.update { old ->
                                old.copy(disabledTools = if (enabled) old.disabledTools - tool.name else old.disabledTools + tool.name)
                            }
                        })
                    }
                    Button(onClick = { editing = tool }, style = ButtonStyle.Ghost) { Text(tr("编辑描述")) }
                }
            }
        }
    }
    editing?.let { tool ->
        key(tool.name) {
            val draft = rememberTextFieldState(preferences.descriptions[tool.name] ?: tool.description)
            IrioAlertDialog(visible = true, onDismissRequest = { editing = null }) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    DialogTitle(tool.name)
                    TextField(
                        state = draft,
                        modifier = Modifier.fillMaxWidth(),
                        inputTransformation = InputTransformation.maxLength(12_000),
                        lineLimits = TextFieldLineLimits.MultiLine(minHeightInLines = 3, maxHeightInLines = 7),
                        accessibilityLabel = tr("工具描述"),
                    )
                    Button(onClick = {
                        preferences = ToolPreferencesStore.update { it.copy(descriptions = it.descriptions - tool.name) }
                        editing = null
                    }, style = ButtonStyle.Ghost) { Text(tr("恢复默认")) }
                    DialogButtonRow(confirmLabel = tr("保存"), onConfirm = {
                        preferences = ToolPreferencesStore.update {
                            it.copy(descriptions = it.descriptions + (tool.name to draft.text.toString()))
                        }
                        editing = null
                    }, onCancel = { editing = null })
                }
            }
        }
    }
}
