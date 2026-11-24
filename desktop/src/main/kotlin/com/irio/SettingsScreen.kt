package com.irio

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.DataObject
import androidx.compose.material.icons.rounded.Devices
import androidx.compose.material.icons.rounded.Hub
import androidx.compose.material.icons.rounded.Memory
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.Palette
import androidx.compose.material.icons.rounded.SmartToy
import androidx.compose.material.icons.rounded.RecordVoiceOver
import androidx.compose.material.icons.rounded.Terminal
import androidx.compose.material3.Scaffold
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.ui.components.ButtonStyle
import com.composables.ui.components.Icon
import com.composables.ui.components.IconButton
import com.composables.ui.components.Text
import com.composables.ui.theme.backgroundColor
import com.composables.ui.theme.colors
import com.composables.ui.theme.mutedColor
import com.composables.ui.theme.onBackgroundColor
import com.composeunstyled.theme.Theme

@Composable
fun SettingsScreen(
    onBack: () -> Unit,
    onProviders: () -> Unit,
    onLink: () -> Unit,
    onModel: () -> Unit,
    onProfile: () -> Unit,
    onSearch: () -> Unit,
    onAbout: () -> Unit,
    onPersonalization: () -> Unit,
    onOpenSearchResult: (Screen) -> Unit,
    onSpeech: () -> Unit,
    onAppearance: () -> Unit,
    onMemory: () -> Unit,
    onMcp: () -> Unit,
    onLinuxSandbox: () -> Unit,
    onOther: () -> Unit,
) {
    val background = Theme[colors][backgroundColor]
    val content = Theme[colors][onBackgroundColor]
    val softwareInfo = softwareInfoLine(
        platform = "Desktop",
        versionName = DesktopAppBuild.versionName,
        versionCode = DesktopAppBuild.versionCode,
        buildType = DesktopAppBuild.buildType,
    )

    SettingsHazeScaffold(
        title = tr("设置"),
        onBack = onBack,
    ) { topInset, bottomInset ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(bottom = bottomInset),
        ) {
            Column(
                modifier = Modifier
                    .weight(1f)
                    .verticalScroll(rememberScrollState())
                    .padding(top = topInset)
                    .padding(horizontal = 16.dp, vertical = 16.dp),
            ) {
                if (SettingsSearchControl(onOpenSearchResult)) return@Column
                Row(Modifier.fillMaxWidth().clickable(onClick = onProfile).padding(vertical = 8.dp),
                    verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    ProfileAvatar(Modifier.size(44.dp))
                    Text(ProfileStore.name.ifBlank { tr("用户") }, color = content, modifier = Modifier.weight(1f))
                    Icon(IrioIcons.ChevronRight, contentDescription = tr("我"), tint = content, modifier = Modifier.size(18.dp))
                }
                Spacer(Modifier.height(12.dp))
                ListRowButton(
                    label = tr("提供商"),
                    icon = Icons.Rounded.DataObject,
                    onClick = onProviders,
                )
                Spacer(Modifier.height(12.dp))
                ListRowButton(
                    label = tr("模型"),
                    icon = Icons.Rounded.SmartToy,
                    onClick = onModel,
                )
                Spacer(Modifier.height(12.dp))
                ListRowButton(label = tr("搜索"), onClick = onSearch)
                Spacer(Modifier.height(12.dp))
                ListRowButton(label = tr("个性化"), onClick = onPersonalization)
                Spacer(Modifier.height(12.dp))
                ListRowButton(
                    label = "TTS/STT",
                    icon = Icons.Rounded.RecordVoiceOver,
                    onClick = onSpeech,
                )
                Spacer(Modifier.height(12.dp))
                ListRowButton(
                    label = tr("记忆"),
                    icon = Icons.Rounded.Memory,
                    onClick = onMemory,
                )
                Spacer(Modifier.height(12.dp))
                ListRowButton(
                    label = "MCP",
                    icon = Icons.Rounded.Hub,
                    experimental = true,
                    onClick = onMcp,
                )
                Spacer(Modifier.height(12.dp))
                ListRowButton(
                    label = tr("外观"),
                    icon = Icons.Rounded.Palette,
                    onClick = onAppearance,
                )
                Spacer(Modifier.height(12.dp))
                ListRowButton(
                    label = tr("互连"),
                    icon = Icons.Rounded.Devices,
                    onClick = onLink,
                )
                Spacer(Modifier.height(12.dp))
                ListRowButton(
                    label = tr("Linux 沙盒"),
                    icon = Icons.Rounded.Terminal,
                    onClick = onLinuxSandbox,
                )
                Spacer(Modifier.height(12.dp))
                ListRowButton(
                    label = tr("其他"),
                    icon = Icons.Rounded.MoreHoriz,
                    onClick = onOther,
                )
                Spacer(Modifier.height(12.dp))
                ListRowButton(label = tr("关于"), onClick = onAbout)
            }
            Text(
                softwareInfo,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 16.dp, end = 16.dp, bottom = 16.dp),
                color = Theme[colors][mutedColor],
                fontSize = 12.sp,
                textAlign = TextAlign.Center,
            )
        }
    }
}
