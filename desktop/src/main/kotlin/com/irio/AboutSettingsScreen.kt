package com.irio

import androidx.compose.runtime.Composable
import com.composables.ui.components.Text
import java.awt.Desktop
import java.net.URI

@Composable
internal fun AboutSettingsScreen(onBack: () -> Unit) {
    SettingsPageScaffold(title = tr("关于"), onBack = onBack) {
        SettingsSectionCard {
            Text("Irio Windows · Compose Multiplatform")
            Text(softwareInfoLine("Windows", DesktopAppBuild.versionName, DesktopAppBuild.versionCode, DesktopAppBuild.buildType))
        }
        ListRowButton(label = "Irio Docs", onClick = { openIrioResource("https://irio.relithy.space/docs/") })
        ListRowButton(label = tr("发布下载"), onClick = { openIrioResource("https://irio.relithy.space/releases") })
        ListRowButton(label = "GitHub", onClick = { openIrioResource("https://github.com/Mirikawww/Irio-Windows") })
        SettingsSectionCard {
            Text(tr("鸣谢"))
            Text("Kotlin · Compose Multiplatform · Composables UI · Lucide · Mermaid Compose")
        }
    }
}

private fun openIrioResource(url: String) {
    runCatching { Desktop.getDesktop().browse(URI(url)) }
}
